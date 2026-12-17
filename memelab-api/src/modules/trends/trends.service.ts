import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env';
import type { CloudinaryService } from '../../services/cloudinary.service';
import { AppError, NotFoundError } from '../../utils/errors';
import { classifyTrend } from './classifier';
import { computeTrendScore, normalizeEngagement } from './ranking';
import { createTrendAdapters } from './sources';
import { PrismaTrendRepository } from './trends.repository';
import {
  normalizeTrendName,
  type DiscoverySummary,
  type SourceRunResult,
} from './trends.types';

const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRY_DAYS = 45;
const MAX_IMAGE_BYTES = 10_000_000;

export interface ApproveInput {
  name?: string;
  category?: string;
  region?: string;
  imageUrl?: string;
}

export class TrendsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly repo: PrismaTrendRepository,
    private readonly cloudinary: CloudinaryService,
    private readonly config: AppConfig,
    private readonly logger: Logger,
  ) {}

  private get cloudinaryConfigured(): boolean {
    const c = this.config.cloudinary;
    return Boolean(c.cloudName && c.apiKey && c.apiSecret);
  }

  private async fetchWithRetry<T>(label: string, fn: () => Promise<T>): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        this.logger.warn({ err, source: label, attempt: attempt + 1 }, 'Trend source fetch failed, retrying');
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Source fetch failed');
  }

  /** One discovery pass over all configured sources. Safe to run concurrently
   *  with request handling; upserts are idempotent per (source, externalId). */
  async runDiscovery(now: Date = new Date()): Promise<DiscoverySummary> {
    const startedAt = now.toISOString();
    const sources: SourceRunResult[] = [];
    const adapters = createTrendAdapters(this.config);

    for (const adapter of adapters) {
      const base: SourceRunResult = {
        source: adapter.name,
        configured: adapter.configured,
        ok: true,
        fetched: 0,
        created: 0,
        updated: 0,
      };
      if (!adapter.configured) {
        this.logger.warn({ source: adapter.name }, 'Trend source not configured, skipping');
        sources.push({ ...base, ok: false, error: 'not configured' });
        continue;
      }
      try {
        const items = await this.fetchWithRetry(adapter.name, () => adapter.fetch());
        base.fetched = items.length;
        const maxEngagement = items.reduce((max, item) => Math.max(max, item.engagement ?? 0), 0);

        for (const item of items) {
          const classification = classifyTrend(item);
          const region = item.regionHint ?? classification.region;
          const normalized = normalizeTrendName(item.name);
          const existing = await this.prisma.trendCandidate.findUnique({
            where: { source_externalId: { source: item.source, externalId: item.externalId } },
          });
          const crossSourceDup = existing
            ? null
            : await this.repo.findByNormalizedName(normalized, new Date(now.getTime() - 14 * DAY_MS));
          const sourcesSeen = Math.max(
            existing?.sourcesSeen ?? 1,
            crossSourceDup && crossSourceDup.source !== item.source ? 2 : 1,
          );
          const trendScore = computeTrendScore(
            {
              firstSeenAt: existing?.firstSeenAt ?? now,
              lastSeenAt: now,
              engagementNormalized: normalizeEngagement(item.engagement, maxEngagement),
              sourcesSeen,
              region,
            },
            now,
          );
          const { candidate, created } = await this.repo.upsert({
            source: item.source,
            externalId: item.externalId,
            name: item.name,
            description: item.description ?? null,
            category: classification.category,
            region,
            imageUrl: item.imageUrl ?? null,
            imageWidth: item.imageWidth ?? null,
            imageHeight: item.imageHeight ?? null,
            sourceUrl: item.sourceUrl ?? null,
            attribution: item.attribution ?? null,
            engagement: item.engagement ?? null,
            engagementLabel: item.engagementLabel ?? null,
            confidence: classification.confidence,
            explanation: classification.explanation,
            status:
              classification.isMeme && classification.confidence >= 0.55
                ? 'AWAITING_REVIEW'
                : 'DISCOVERED',
            sourcesSeen,
            trendScore,
            lastSeenAt: now,
          });
          void candidate;
          if (created) base.created += 1;
          else base.updated += 1;
        }
        this.logger.info(
          { source: adapter.name, fetched: base.fetched, created: base.created, updated: base.updated },
          'Trend discovery source complete',
        );
      } catch (err) {
        base.ok = false;
        base.error = err instanceof Error ? err.message : 'fetch failed';
        this.logger.error({ err, source: adapter.name }, 'Trend source failed after retries');
      }
      sources.push(base);
    }

    const expired = await this.repo.expireStale(new Date(now.getTime() - EXPIRY_DAYS * DAY_MS));
    if (expired > 0) this.logger.info({ expired }, 'Expired stale trend candidates');

    return { startedAt, finishedAt: new Date().toISOString(), sources, expired };
  }

  async listCandidates(args: {
    status?: string;
    category?: string;
    region?: string;
    search?: string;
    page: number;
    limit: number;
  }) {
    const { candidates, total } = await this.repo.list(args);
    return {
      candidates,
      page: args.page,
      limit: args.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / args.limit)),
    };
  }

  async getCandidate(id: string) {
    const candidate = await this.repo.findById(id);
    if (!candidate) throw new NotFoundError('Trend candidate not found');
    return candidate;
  }

  async listPublicTopics(limit: number) {
    const rows = await this.repo.listPublicTopics(limit);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      region: row.region,
      source: row.source,
      trendDate: row.lastSeenAt,
      trendScore: row.trendScore,
      templateId: row.templateId,
      hasTemplate: Boolean(row.templateId),
    }));
  }

  async reject(id: string) {
    const candidate = await this.getCandidate(id);
    if (candidate.status === 'APPROVED') {
      throw new AppError(409, 'Approved trends cannot be rejected; deactivate the template instead');
    }
    return this.repo.updateStatus(id, 'REJECTED');
  }

  private async verifyImage(url: string, uploadBuffer: boolean): Promise<Buffer | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.trendDiscovery.timeoutMs);
    try {
      const head = await fetch(url, { method: 'HEAD', signal: controller.signal });
      if (!head.ok) throw new AppError(422, `Image URL could not be verified (HTTP ${head.status})`);
      const contentType = head.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/')) {
        throw new AppError(422, 'URL does not point to an image');
      }
      const length = Number(head.headers.get('content-length') ?? '0');
      if (length > MAX_IMAGE_BYTES) throw new AppError(422, 'Image exceeds the 10 MB limit');
      if (!uploadBuffer) return null;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new AppError(422, 'Image download failed during verification');
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength > MAX_IMAGE_BYTES) throw new AppError(422, 'Image exceeds the 10 MB limit');
      return buffer;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(422, 'Image URL could not be verified');
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Promote a candidate to a usable Template. The asset must be verified
   * reachable and an image. Reddit-sourced items never reuse the scraped
   * post image automatically — an admin must supply a rights-verified URL.
   * When Cloudinary is configured the asset is re-hosted there; otherwise
   * the verified source URL is stored with attribution recorded.
   */
  async approve(id: string, input: ApproveInput) {
    const candidate = await this.getCandidate(id);
    const existingTemplate = await this.prisma.template.findUnique({
      where: { candidateId: candidate.id },
    });
    if (existingTemplate) {
      if (candidate.status !== 'APPROVED') await this.repo.updateStatus(id, 'APPROVED', existingTemplate.id);
      return existingTemplate;
    }

    const adminSupplied = Boolean(input.imageUrl?.trim());
    if (!adminSupplied && candidate.source === 'REDDIT') {
      throw new AppError(
        422,
        'Reddit-sourced trends require an admin-supplied, rights-verified image URL — scraped post images are not redistributed automatically',
      );
    }
    const imageUrl = input.imageUrl?.trim() || candidate.imageUrl;
    if (!imageUrl) {
      throw new AppError(422, 'No usable template image for this trend — supply a rights-verified image URL to approve');
    }

    const buffer = await this.verifyImage(imageUrl, this.cloudinaryConfigured);
    let finalUrl = imageUrl;
    let publicId: string | null = null;
    if (buffer) {
      const uploaded = await this.cloudinary.upload(buffer);
      finalUrl = uploaded.url;
      publicId = uploaded.publicId;
    }

    const template = await this.prisma.template.create({
      data: {
        name: (input.name?.trim() || candidate.name).slice(0, 120),
        imageUrl: finalUrl,
        imagePublicId: publicId,
        category: (input.category?.trim() || candidate.category || 'Reactions').slice(0, 80),
        isActive: true,
        source: candidate.source,
        sourceUrl: candidate.sourceUrl,
        attribution: candidate.attribution,
        region: input.region?.trim() || candidate.region,
        trendDate: candidate.lastSeenAt,
        trendScore: candidate.trendScore,
        candidateId: candidate.id,
      },
    });
    await this.repo.updateStatus(candidate.id, 'APPROVED', template.id);
    return template;
  }
}
