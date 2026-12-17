import type { Prisma, PrismaClient, TrendCandidate } from '@prisma/client';
import { normalizeTrendName } from './trends.types';

export interface ListCandidatesArgs {
  status?: string;
  category?: string;
  region?: string;
  search?: string;
  page: number;
  limit: number;
}

export interface UpsertCandidateData {
  source: string;
  externalId: string;
  name: string;
  description: string | null;
  category: string | null;
  region: string | null;
  imageUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  sourceUrl: string | null;
  attribution: string | null;
  engagement: number | null;
  engagementLabel: string | null;
  confidence: number;
  explanation: string | null;
  status: string;
  sourcesSeen: number;
  trendScore: number;
  lastSeenAt: Date;
}

export class PrismaTrendRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsert(data: UpsertCandidateData): Promise<{ candidate: TrendCandidate; created: boolean }> {
    const existing = await this.prisma.trendCandidate.findUnique({
      where: { source_externalId: { source: data.source, externalId: data.externalId } },
    });
    const payload: Prisma.TrendCandidateUncheckedCreateInput = {
      source: data.source,
      externalId: data.externalId,
      name: data.name,
      description: data.description,
      category: data.category,
      region: data.region,
      imageUrl: data.imageUrl,
      imageWidth: data.imageWidth,
      imageHeight: data.imageHeight,
      sourceUrl: data.sourceUrl,
      attribution: data.attribution,
      engagement: data.engagement,
      engagementLabel: data.engagementLabel,
      confidence: data.confidence,
      explanation: data.explanation,
      status: data.status,
      sourcesSeen: data.sourcesSeen,
      trendScore: data.trendScore,
      lastSeenAt: data.lastSeenAt,
    };
    if (!existing) {
      const candidate = await this.prisma.trendCandidate.create({ data: payload });
      return { candidate, created: true };
    }
    const candidate = await this.prisma.trendCandidate.update({
      where: { id: existing.id },
      data: {
        ...payload,
        // Never resurrect a reviewed candidate through rediscovery.
        status:
          existing.status === 'REJECTED' || existing.status === 'APPROVED'
            ? existing.status
            : existing.status === 'EXPIRED'
              ? data.status
              : existing.status,
        sourcesSeen: Math.max(existing.sourcesSeen, data.sourcesSeen),
        updatedAt: new Date(),
      },
    });
    return { candidate, created: false };
  }

  async findById(id: string): Promise<TrendCandidate | null> {
    return this.prisma.trendCandidate.findUnique({ where: { id } });
  }

  async findByNormalizedName(name: string, since: Date): Promise<TrendCandidate | null> {
    const rows = await this.prisma.trendCandidate.findMany({
      where: { lastSeenAt: { gte: since } },
      take: 500,
      orderBy: { lastSeenAt: 'desc' },
    });
    return rows.find((row) => normalizeTrendName(row.name) === name) ?? null;
  }

  async list(
    args: ListCandidatesArgs,
  ): Promise<{ candidates: TrendCandidate[]; total: number }> {
    const where: Prisma.TrendCandidateWhereInput = {
      ...(args.status ? { status: args.status } : {}),
      ...(args.category ? { category: args.category } : {}),
      ...(args.region ? { region: args.region } : {}),
      ...(args.search
        ? { name: { contains: args.search, mode: 'insensitive' as const } }
        : {}),
    };
    const [candidates, total] = await Promise.all([
      this.prisma.trendCandidate.findMany({
        where,
        orderBy: [
          { trendScore: { sort: 'desc', nulls: 'last' } },
          { lastSeenAt: 'desc' },
        ],
        skip: (args.page - 1) * args.limit,
        take: args.limit,
      }),
      this.prisma.trendCandidate.count({ where }),
    ]);
    return { candidates, total };
  }

  /** Public discovery topics (no asset promised until approval). */
  async listPublicTopics(limit: number): Promise<TrendCandidate[]> {
    return this.prisma.trendCandidate.findMany({
      where: { status: { in: ['AWAITING_REVIEW', 'APPROVED'] } },
      orderBy: [
        { trendScore: { sort: 'desc', nulls: 'last' } },
        { lastSeenAt: 'desc' },
      ],
      take: limit,
    });
  }

  async updateStatus(
    id: string,
    status: string,
    templateId?: string | null,
  ): Promise<TrendCandidate> {
    return this.prisma.trendCandidate.update({
      where: { id },
      data: { status, ...(templateId !== undefined ? { templateId } : {}) },
    });
  }

  async expireStale(cutoff: Date): Promise<number> {
    const result = await this.prisma.trendCandidate.updateMany({
      where: {
        status: { in: ['DISCOVERED', 'AWAITING_REVIEW'] },
        lastSeenAt: { lt: cutoff },
      },
      data: { status: 'EXPIRED' },
    });
    return result.count;
  }
}
