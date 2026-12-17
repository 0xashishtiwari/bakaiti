import type { GeneratedMeme, GeneratedMemeEvent, MemeGenerationJob, MemeIdea, MemePerformanceSnapshot, TrendResearch } from '@prisma/client';
import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  CitedSource,
  CreateGeneratedMemeEventData,
  CreateMemeGenerationJobData,
  GeneratedMemeEventRecord,
  GeneratedMemeQuality,
  GeneratedMemeRecord,
  GeneratedMemeRepository,
  IdeaQualityScores,
  MemeGenerationJobRecord,
  MemeGenerationJobRepository,
  MemeIdeaRecord,
  MemeIdeaRepository,
  MemePerformanceRepository,
  MemePerformanceSnapshotRecord,
  UpsertMemePerformanceSnapshotData,
  TrendResearchRecord,
  TrendResearchRepository,
  UpdateMemeGenerationJobData,
  UpsertGeneratedMemeData,
  UpsertMemeIdeaData,
  UpsertTrendResearchData,
} from '../../types/domain';

function toRecord(row: MemeGenerationJob): MemeGenerationJobRecord {
  return {
    id: row.id,
    trigger: row.trigger,
    status: row.status as MemeGenerationJobRecord['status'],
    discovered: row.discovered,
    created: row.created,
    updated: row.updated,
    expired: row.expired,
    candidates: row.candidates,
    duplicates: row.duplicates,
    researched: row.researched,
    ideasGenerated: row.ideasGenerated,
    ideasAccepted: row.ideasAccepted,
    ideasRejected: row.ideasRejected,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    generated: row.generated,
    published: row.published,
    rejected: row.rejected,
    searchCalls: row.searchCalls,
    llmCalls: row.llmCalls,
    imageCalls: row.imageCalls,
    estCostUsd: row.estCostUsd,
    error: row.error,
    lockedBy: row.lockedBy,
    lockExpiresAt: row.lockExpiresAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaMemeGenerationJobRepository implements MemeGenerationJobRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: CreateMemeGenerationJobData): Promise<MemeGenerationJobRecord> {
    const row = await this.prisma.memeGenerationJob.create({ data: { trigger: data.trigger } });
    return toRecord(row);
  }

  async findById(id: string): Promise<MemeGenerationJobRecord | null> {
    const row = await this.prisma.memeGenerationJob.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  }

  async findActive(): Promise<MemeGenerationJobRecord | null> {
    const row = await this.prisma.memeGenerationJob.findFirst({
      where: { status: { in: ['QUEUED', 'RUNNING'] } },
      orderBy: { createdAt: 'asc' },
    });
    return row ? toRecord(row) : null;
  }

  async listRecent(limit: number): Promise<MemeGenerationJobRecord[]> {
    const rows = await this.prisma.memeGenerationJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(toRecord);
  }

  async countByStatus(): Promise<Record<string, number>> {
    const rows = await this.prisma.memeGenerationJob.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    return Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
  }

  async countCreatedSince(since: Date): Promise<number> {
    return this.prisma.memeGenerationJob.count({ where: { createdAt: { gte: since } } });
  }

  async claimNext(
    lockedBy: string,
    lockExpiresAt: Date,
    now: Date,
  ): Promise<MemeGenerationJobRecord | null> {
    // Global single-flight: never claim a QUEUED job while another
    // instance holds a live (non-expired) RUNNING lock. Without this,
    // two processes can run different jobs concurrently and overwrite
    // each other's TrendResearch upserts (observed live Dec-2026).
    const liveRunning = await this.prisma.memeGenerationJob.findFirst({
      where: {
        status: 'RUNNING',
        lockExpiresAt: { gte: now },
        lockedBy: { not: lockedBy },
      },
    });
    if (liveRunning) return null;

    const candidate = await this.prisma.memeGenerationJob.findFirst({
      where: {
        OR: [
          { status: 'QUEUED' },
          { status: 'RUNNING', lockExpiresAt: { lt: now } },
        ],
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!candidate) return null;

    const claimed = await this.prisma.memeGenerationJob.updateMany({
      where: {
        id: candidate.id,
        OR: [{ lockedBy: null }, { lockedBy: lockedBy }, { lockExpiresAt: { lt: now } }],
      },
      data: {
        status: 'RUNNING',
        lockedBy,
        lockExpiresAt,
        startedAt: candidate.startedAt ?? now,
        error: null,
      },
    });
    if (claimed.count !== 1) return null;
    return this.findById(candidate.id);
  }

  async update(
    id: string,
    data: UpdateMemeGenerationJobData,
  ): Promise<MemeGenerationJobRecord> {
    const row = await this.prisma.memeGenerationJob.update({ where: { id }, data });
    return toRecord(row);
  }

  async releaseLock(id: string): Promise<void> {
    await this.prisma.memeGenerationJob.updateMany({
      where: { id },
      data: { lockedBy: null, lockExpiresAt: null },
    });
  }
}

function toResearchRecord(row: TrendResearch): TrendResearchRecord {
  return {
    id: row.id,
    candidateId: row.candidateId,
    jobId: row.jobId,
    status: row.status,
    summary: row.summary,
    verifiedFacts: (row.verifiedFacts as string[]) ?? [],
    sources: (row.sources as unknown as CitedSource[]) ?? [],
    evidenceUrls: (row.evidenceUrls as string[]) ?? [],
    fabricatedRefs: row.fabricatedRefs,
    region: row.region,
    language: row.language,
    category: row.category,
    confidence: row.confidence,
    memePotential: row.memePotential,
    isMemeWorthy: row.isMemeWorthy,
    opportunityScore: row.opportunityScore,
    rejectionReasons: (row.rejectionReasons as string[] | null) ?? null,
    provider: row.provider,
    model: row.model,
    searchCalls: row.searchCalls,
    llmCalls: row.llmCalls,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaTrendResearchRepository implements TrendResearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertByCandidate(data: UpsertTrendResearchData): Promise<TrendResearchRecord> {
    const { candidateId, ...fields } = data;
    const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
    const asNullableJson = (
      value: string[] | null | undefined,
    ): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined =>
      value === undefined ? undefined : value === null ? Prisma.JsonNull : asJson(value);
    const row = await this.prisma.trendResearch.upsert({
      where: { candidateId },
      create: {
        ...data,
        sources: asJson(data.sources),
        rejectionReasons: asNullableJson(data.rejectionReasons),
      },
      update: {
        ...fields,
        sources: asJson(fields.sources),
        rejectionReasons: asNullableJson(fields.rejectionReasons),
      },
    });
    return toResearchRecord(row);
  }

  async findByCandidateId(candidateId: string): Promise<TrendResearchRecord | null> {
    const row = await this.prisma.trendResearch.findUnique({ where: { candidateId } });
    return row ? toResearchRecord(row) : null;
  }

  async findByJobId(jobId: string): Promise<TrendResearchRecord[]> {
    const rows = await this.prisma.trendResearch.findMany({
      where: { jobId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toResearchRecord);
  }
}

function toIdeaRecord(row: MemeIdea): MemeIdeaRecord {
  return {
    id: row.id,
    sourceTrendId: row.sourceTrendId,
    researchId: row.researchId,
    jobId: row.jobId,
    title: row.title,
    caption: row.caption,
    setup: row.setup,
    punchline: row.punchline,
    format: row.format,
    targetAudience: row.targetAudience,
    language: row.language,
    humorStyle: row.humorStyle,
    contextSummary: row.contextSummary,
    confidence: row.confidence,
    status: row.status,
    qualityScores: row.qualityScores as unknown as IdeaQualityScores,
    rejectionReasons: (row.rejectionReasons as unknown as string[] | null) ?? null,
    dedupeKey: row.dedupeKey,
    provider: row.provider,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaMemeIdeaRepository implements MemeIdeaRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertByDedupeKey(data: UpsertMemeIdeaData): Promise<MemeIdeaRecord> {
    const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
    const asNullableJson =
      data.rejectionReasons === undefined
        ? undefined
        : data.rejectionReasons === null
          ? Prisma.JsonNull
          : asJson(data.rejectionReasons);
    const row = await this.prisma.memeIdea.upsert({
      where: { researchId_dedupeKey: { researchId: data.researchId, dedupeKey: data.dedupeKey } },
      create: {
        ...data,
        qualityScores: asJson(data.qualityScores),
        rejectionReasons: asNullableJson,
      },
      update: {
        sourceTrendId: data.sourceTrendId,
        jobId: data.jobId ?? null,
        title: data.title,
        caption: data.caption,
        setup: data.setup,
        punchline: data.punchline,
        format: data.format,
        targetAudience: data.targetAudience,
        language: data.language,
        humorStyle: data.humorStyle,
        contextSummary: data.contextSummary,
        confidence: data.confidence,
        status: data.status,
        qualityScores: asJson(data.qualityScores),
        rejectionReasons: asNullableJson,
        provider: data.provider ?? null,
        model: data.model ?? null,
        inputTokens: data.inputTokens ?? null,
        outputTokens: data.outputTokens ?? null,
      },
    });
    return toIdeaRecord(row);
  }

  async findById(id: string): Promise<MemeIdeaRecord | null> {
    const row = await this.prisma.memeIdea.findUnique({ where: { id } });
    return row ? toIdeaRecord(row) : null;
  }

  async findByCandidateId(candidateId: string): Promise<MemeIdeaRecord[]> {
    const rows = await this.prisma.memeIdea.findMany({
      where: { sourceTrendId: candidateId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toIdeaRecord);
  }

  async findAcceptedByCandidateId(candidateId: string): Promise<MemeIdeaRecord[]> {
    const rows = await this.prisma.memeIdea.findMany({
      where: { sourceTrendId: candidateId, status: 'ACCEPTED' },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toIdeaRecord);
  }

  async listRecent(args: { limit: number; status?: string }): Promise<MemeIdeaRecord[]> {
    const rows = await this.prisma.memeIdea.findMany({
      where: args.status ? { status: args.status } : {},
      orderBy: { createdAt: 'desc' },
      take: args.limit,
    });
    return rows.map(toIdeaRecord);
  }
}

function toGeneratedMemeRecord(row: GeneratedMeme): GeneratedMemeRecord {
  return {
    id: row.id,
    ideaId: row.ideaId,
    researchId: row.researchId,
    sourceTrendId: row.sourceTrendId,
    jobId: row.jobId,
    method: row.method,
    templateId: row.templateId,
    templateSource: row.templateSource,
    templateSourceUrl: row.templateSourceUrl,
    attribution: row.attribution,
    rightsStatus: row.rightsStatus,
    rightsBasis: row.rightsBasis,
    imageUrl: row.imageUrl,
    imagePublicId: row.imagePublicId,
    width: row.width,
    height: row.height,
    format: row.format,
    imageHash: row.imageHash,
    generationProvider: row.generationProvider,
    generationModel: row.generationModel,
    status: row.status,
    qualityScores: row.qualityScores as unknown as GeneratedMemeQuality,
    rejectionReasons: (row.rejectionReasons as unknown as string[] | null) ?? null,
    reviewReason: row.reviewReason,
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt,
    postId: row.postId,
    publishedBy: row.publishedBy,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaGeneratedMemeRepository implements GeneratedMemeRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertByIdeaId(data: UpsertGeneratedMemeData): Promise<GeneratedMemeRecord> {
    const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
    const asNullableJson =
      data.rejectionReasons === undefined
        ? undefined
        : data.rejectionReasons === null
          ? Prisma.JsonNull
          : asJson(data.rejectionReasons);
    const row = await this.prisma.generatedMeme.upsert({
      where: { ideaId: data.ideaId },
      create: {
        ...data,
        qualityScores: asJson(data.qualityScores),
        rejectionReasons: asNullableJson,
      },
      update: {
        researchId: data.researchId,
        sourceTrendId: data.sourceTrendId,
        jobId: data.jobId ?? null,
        method: data.method,
        templateId: data.templateId ?? null,
        templateSource: data.templateSource ?? null,
        templateSourceUrl: data.templateSourceUrl ?? null,
        attribution: data.attribution ?? null,
        rightsStatus: data.rightsStatus,
        rightsBasis: data.rightsBasis ?? null,
        imageUrl: data.imageUrl ?? null,
        imagePublicId: data.imagePublicId ?? null,
        width: data.width ?? null,
        height: data.height ?? null,
        format: data.format ?? null,
        imageHash: data.imageHash ?? null,
        generationProvider: data.generationProvider ?? null,
        generationModel: data.generationModel ?? null,
        status: data.status,
        qualityScores: asJson(data.qualityScores),
        rejectionReasons: asNullableJson,
        // A fresh generation attempt resets any previous review decision
        // and publish linkage (generation never touches PUBLISHED rows —
        // the generation node skips them — so this only fires on retries
        // of FAILED/REJECTED rows).
        reviewReason: null,
        reviewedBy: null,
        reviewedAt: null,
        postId: null,
        publishedBy: null,
        publishedAt: null,
      },
    });
    return toGeneratedMemeRecord(row);
  }

  async findById(id: string): Promise<GeneratedMemeRecord | null> {
    const row = await this.prisma.generatedMeme.findUnique({ where: { id } });
    return row ? toGeneratedMemeRecord(row) : null;
  }

  async findByIdeaId(ideaId: string): Promise<GeneratedMemeRecord | null> {
    const row = await this.prisma.generatedMeme.findUnique({ where: { ideaId } });
    return row ? toGeneratedMemeRecord(row) : null;
  }

  async findByImageHash(imageHash: string): Promise<GeneratedMemeRecord | null> {
    const row = await this.prisma.generatedMeme.findFirst({ where: { imageHash } });
    return row ? toGeneratedMemeRecord(row) : null;
  }

  async listRecent(args: { limit: number; status?: string }): Promise<GeneratedMemeRecord[]> {
    const rows = await this.prisma.generatedMeme.findMany({
      where: args.status ? { status: args.status } : {},
      orderBy: { createdAt: 'desc' },
      take: args.limit,
    });
    return rows.map(toGeneratedMemeRecord);
  }

  async updateReview(
    id: string,
    data: { status: string; reviewedBy: string | null; reviewedAt: Date; reviewReason?: string | null },
  ): Promise<GeneratedMemeRecord> {
    const row = await this.prisma.generatedMeme.update({
      where: { id },
      data: {
        status: data.status,
        reviewedBy: data.reviewedBy,
        reviewedAt: data.reviewedAt,
        ...(data.reviewReason !== undefined ? { reviewReason: data.reviewReason } : {}),
      },
    });
    return toGeneratedMemeRecord(row);
  }

  async claimForPublish(id: string, staleBefore?: Date): Promise<boolean> {
    const result = await this.prisma.generatedMeme.updateMany({
      where: {
        id,
        postId: null,
        OR: [
          { status: 'APPROVED' },
          ...(staleBefore ? [{ status: 'PUBLISHING', updatedAt: { lt: staleBefore } }] : []),
        ],
      },
      data: { status: 'PUBLISHING' },
    });
    return result.count === 1;
  }

  async completePublish(
    id: string,
    data: { postId: string; publishedBy: string | null; publishedAt: Date },
  ): Promise<GeneratedMemeRecord | null> {
    const result = await this.prisma.generatedMeme.updateMany({
      where: { id, status: 'PUBLISHING', postId: null },
      data: { status: 'PUBLISHED', postId: data.postId, publishedBy: data.publishedBy, publishedAt: data.publishedAt },
    });
    if (result.count !== 1) return null;
    return this.findById(id);
  }

  async releasePublishClaim(id: string): Promise<void> {
    await this.prisma.generatedMeme.updateMany({
      where: { id, status: 'PUBLISHING' },
      data: { status: 'APPROVED' },
    });
  }

  async recordEvent(data: CreateGeneratedMemeEventData): Promise<GeneratedMemeEventRecord> {
    const row = await this.prisma.generatedMemeEvent.create({
      data: {
        generatedMemeId: data.generatedMemeId,
        actorId: data.actorId,
        action: data.action,
        reason: data.reason ?? null,
        postId: data.postId ?? null,
      },
    });
    return toGeneratedMemeEventRecord(row);
  }

  async listEvents(generatedMemeId: string): Promise<GeneratedMemeEventRecord[]> {
    const rows = await this.prisma.generatedMemeEvent.findMany({
      where: { generatedMemeId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toGeneratedMemeEventRecord);
  }
}

function toSnapshotRecord(row: MemePerformanceSnapshot): MemePerformanceSnapshotRecord {
  return {
    id: row.id,
    generatedMemeId: row.generatedMemeId,
    ideaId: row.ideaId,
    postId: row.postId,
    researchId: row.researchId,
    sourceTrendId: row.sourceTrendId,
    category: row.category,
    format: row.format,
    language: row.language,
    humorStyle: row.humorStyle,
    likes: row.likes,
    comments: row.comments,
    views: row.views,
    shares: row.shares,
    windowStart: row.windowStart,
    capturedAt: row.capturedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaMemePerformanceRepository implements MemePerformanceRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertSnapshot(data: UpsertMemePerformanceSnapshotData): Promise<MemePerformanceSnapshotRecord> {
    const row = await this.prisma.memePerformanceSnapshot.upsert({
      where: { postId_windowStart: { postId: data.postId, windowStart: data.windowStart } },
      create: { ...data },
      update: {
        generatedMemeId: data.generatedMemeId,
        ideaId: data.ideaId,
        researchId: data.researchId ?? null,
        sourceTrendId: data.sourceTrendId ?? null,
        category: data.category ?? null,
        format: data.format ?? null,
        language: data.language ?? null,
        humorStyle: data.humorStyle ?? null,
        likes: data.likes,
        comments: data.comments,
        views: data.views ?? null,
        shares: data.shares ?? null,
        capturedAt: data.capturedAt,
      },
    });
    return toSnapshotRecord(row);
  }

  async listByGeneratedMemeId(generatedMemeId: string): Promise<MemePerformanceSnapshotRecord[]> {
    const rows = await this.prisma.memePerformanceSnapshot.findMany({
      where: { generatedMemeId },
      orderBy: { capturedAt: 'asc' },
    });
    return rows.map(toSnapshotRecord);
  }

  async listRecent(args: { limit: number }): Promise<MemePerformanceSnapshotRecord[]> {
    const rows = await this.prisma.memePerformanceSnapshot.findMany({
      orderBy: { capturedAt: 'desc' },
      take: args.limit,
    });
    return rows.map(toSnapshotRecord);
  }
}

function toGeneratedMemeEventRecord(row: GeneratedMemeEvent): GeneratedMemeEventRecord {
  return {
    id: row.id,
    generatedMemeId: row.generatedMemeId,
    actorId: row.actorId,
    action: row.action,
    reason: row.reason,
    postId: row.postId,
    createdAt: row.createdAt,
  };
}
