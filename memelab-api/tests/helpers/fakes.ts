import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import { createApp, type AppDependencies } from '../../src/app';
import { loadConfig, type AppConfig } from '../../src/config/env';
import type { CloudinaryService } from '../../src/services/cloudinary.service';
import {
  toPublicUser,
  type CommentRecord,
  type CommentRepository,
  type CommentWithAuthor,
  type CreateCommentData,
  type CreatePostData,
  type CreateUserData,
  type Cursor,
  type LikeRepository,
  type ListTemplatesArgs,
  type CreateMemeGenerationJobData,
  type MemeGenerationJobRecord,
  type MemeGenerationJobRepository,
  type CreateGeneratedMemeEventData,
  type GeneratedMemeEventRecord,
  type GeneratedMemeRecord,
  type GeneratedMemeRepository,
  type MemeIdeaRecord,
  type MemeIdeaRepository,
  type MemePerformanceRepository,
  type MemePerformanceSnapshotRecord,
  type UpsertMemePerformanceSnapshotData,
  type UpsertGeneratedMemeData,
  type UpsertMemeIdeaData,
  type PostRecord,
  type PostRepository,
  type PostWithAuthor,
  type TemplateRecord,
  type TemplateRepository,
  type TrendResearchRecord,
  type TrendResearchRepository,
  type UpsertTrendResearchData,
  type UpdatePostData,
  type UpdateUserData,
  type UserRecord,
  type UserRepository,
} from '../../src/types/domain';
import { AppError, UniqueConstraintError } from '../../src/utils/errors';
import type { AiMemeRunner } from '../../src/modules/ai-meme-engine/ai-meme.service';
import type {
  IdeationInput,
  IdeationOutput,
  LlmProvider,
  ResearchSynthesis,
  ResearchSynthesisInput,
} from '../../src/modules/ai-meme-engine/providers/llm/llm.interface';
import type { WebExtractClient } from '../../src/modules/ai-meme-engine/tools/web-extract.tool';
import type {
  WebSearchClient,
  WebSearchOptions,
  WebSearchResult,
} from '../../src/modules/ai-meme-engine/tools/web-search.tool';

interface StoredPost extends PostRecord {
  seq: number;
}

interface StoredComment extends CommentRecord {
  seq: number;
}

interface StoredLike {
  userId: string;
  postId: string;
}

export class FakeDb {
  users = new Map<string, UserRecord>();
  posts = new Map<string, StoredPost>();
  comments = new Map<string, StoredComment>();
  likes: StoredLike[] = [];
  templates = new Map<string, TemplateRecord>();
  private seq = 0;

  nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  addTemplate(data: {
    name: string;
    category: string;
    isActive?: boolean;
    imageUrl?: string;
  }): TemplateRecord {
    const now = new Date();
    const template: TemplateRecord = {
      id: randomUUID(),
      name: data.name,
      imageUrl: data.imageUrl ?? `https://example.test/templates/${data.name}.jpg`,
      imagePublicId: null,
      category: data.category,
      isActive: data.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.templates.set(template.id, template);
    return template;
  }

  backdatePost(postId: string, createdAt: Date): void {
    const post = this.posts.get(postId);
    if (post) post.createdAt = createdAt;
  }

  authorOf(userId: string) {
    const user = this.users.get(userId);
    if (!user) throw new Error(`FakeDb: unknown user ${userId}`);
    return toPublicUser(user);
  }

  withAuthor(post: StoredPost): PostWithAuthor {
    const { seq: _seq, ...record } = post;
    return {
      ...record,
      author: this.authorOf(post.userId),
      likeCount: this.likes.filter((l) => l.postId === post.id).length,
      commentCount: [...this.comments.values()].filter((c) => c.postId === post.id).length,
    };
  }
}

class FakeUserRepository implements UserRepository {
  constructor(private readonly db: FakeDb) {}

  async create(data: CreateUserData): Promise<UserRecord> {
    for (const user of this.db.users.values()) {
      if (user.email === data.email || user.username === data.username) {
        throw new UniqueConstraintError();
      }
    }
    const now = new Date();
    const user: UserRecord = {
      id: randomUUID(),
      username: data.username,
      email: data.email,
      passwordHash: data.passwordHash,
      displayName: data.displayName,
      avatarUrl: data.avatarUrl ?? null,
      bio: data.bio ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.db.users.set(user.id, user);
    return user;
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.db.users.get(id) ?? null;
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    for (const user of this.db.users.values()) {
      if (user.username === username) return user;
    }
    return null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    for (const user of this.db.users.values()) {
      if (user.email === email) return user;
    }
    return null;
  }

  async update(id: string, data: UpdateUserData): Promise<UserRecord> {
    const user = this.db.users.get(id);
    if (!user) throw new Error('FakeDb: user not found on update');
    if (data.username) {
      const clash = [...this.db.users.values()].find(
        (u) => u.username === data.username && u.id !== id,
      );
      if (clash) throw new UniqueConstraintError();
    }
    const updated: UserRecord = {
      ...user,
      ...(data.username !== undefined ? { username: data.username } : {}),
      ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
      ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
      ...(data.bio !== undefined ? { bio: data.bio } : {}),
      updatedAt: new Date(),
    };
    this.db.users.set(id, updated);
    return updated;
  }
}

class FakePostRepository implements PostRepository {
  constructor(private readonly db: FakeDb) {}

  async create(data: CreatePostData): Promise<PostRecord> {
    const now = new Date();
    const post: StoredPost = {
      id: randomUUID(),
      userId: data.userId,
      type: data.type,
      content: data.content,
      imageUrl: data.imageUrl,
      imagePublicId: data.imagePublicId,
      createdAt: now,
      updatedAt: now,
      seq: this.db.nextSeq(),
    };
    this.db.posts.set(post.id, post);
    const { seq: _seq, ...record } = post;
    return record;
  }

  async findById(id: string): Promise<PostRecord | null> {
    const post = this.db.posts.get(id);
    if (!post) return null;
    const { seq: _seq, ...record } = post;
    return record;
  }

  async findByIdWithAuthor(id: string): Promise<PostWithAuthor | null> {
    const post = this.db.posts.get(id);
    return post ? this.db.withAuthor(post) : null;
  }

  private sortedDesc(posts: StoredPost[]): StoredPost[] {
    return [...posts].sort((a, b) => {
      const byDate = b.createdAt.getTime() - a.createdAt.getTime();
      return byDate !== 0 ? byDate : b.seq - a.seq;
    });
  }

  async findFeed(args: {
    limit: number;
    cursor?: Cursor | null;
    authorId?: string;
  }): Promise<PostWithAuthor[]> {
    let rows = [...this.db.posts.values()];
    if (args.authorId) rows = rows.filter((p) => p.userId === args.authorId);
    rows = this.sortedDesc(rows);
    if (args.cursor) {
      const cursorSeq = this.db.posts.get(args.cursor.id)?.seq ?? Number.MAX_SAFE_INTEGER;
      rows = rows.filter(
        (p) =>
          p.createdAt.getTime() < args.cursor!.createdAt.getTime() ||
          (p.createdAt.getTime() === args.cursor!.createdAt.getTime() && p.seq < cursorSeq),
      );
    }
    return rows.slice(0, args.limit).map((p) => this.db.withAuthor(p));
  }

  async findRecentWithEngagement(since: Date): Promise<PostWithAuthor[]> {
    const rows = this.sortedDesc(
      [...this.db.posts.values()].filter((p) => p.createdAt >= since),
    );
    return rows.slice(0, 500).map((p) => this.db.withAuthor(p));
  }

  async update(id: string, data: UpdatePostData): Promise<PostRecord> {
    const post = this.db.posts.get(id);
    if (!post) throw new Error('FakeDb: post not found on update');
    const updated: StoredPost = {
      ...post,
      ...(data.type !== undefined ? { type: data.type } : {}),
      ...(data.content !== undefined ? { content: data.content } : {}),
      ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
      ...(data.imagePublicId !== undefined ? { imagePublicId: data.imagePublicId } : {}),
      updatedAt: new Date(),
    };
    this.db.posts.set(id, updated);
    const { seq: _seq, ...record } = updated;
    return record;
  }

  async delete(id: string): Promise<void> {
    this.db.posts.delete(id);
    this.db.likes = this.db.likes.filter((l) => l.postId !== id);
    for (const [commentId, comment] of this.db.comments) {
      if (comment.postId === id) this.db.comments.delete(commentId);
    }
  }
}

class FakeLikeRepository implements LikeRepository {
  constructor(private readonly db: FakeDb) {}

  async create(userId: string, postId: string): Promise<void> {
    if (await this.exists(userId, postId)) {
      throw new UniqueConstraintError('Post already liked by this user');
    }
    this.db.likes.push({ userId, postId });
  }

  async delete(userId: string, postId: string): Promise<void> {
    this.db.likes = this.db.likes.filter(
      (l) => !(l.userId === userId && l.postId === postId),
    );
  }

  async exists(userId: string, postId: string): Promise<boolean> {
    return this.db.likes.some((l) => l.userId === userId && l.postId === postId);
  }

  async countByPost(postId: string): Promise<number> {
    return this.db.likes.filter((l) => l.postId === postId).length;
  }

  async findLikedPostIds(userId: string, postIds: string[]): Promise<Set<string>> {
    const wanted = new Set(postIds);
    return new Set(
      this.db.likes
        .filter((l) => l.userId === userId && wanted.has(l.postId))
        .map((l) => l.postId),
    );
  }
}

class FakeCommentRepository implements CommentRepository {
  constructor(private readonly db: FakeDb) {}

  async create(data: CreateCommentData): Promise<CommentWithAuthor> {
    const now = new Date();
    const comment: StoredComment = {
      id: randomUUID(),
      userId: data.userId,
      postId: data.postId,
      content: data.content,
      createdAt: now,
      updatedAt: now,
      seq: this.db.nextSeq(),
    };
    this.db.comments.set(comment.id, comment);
    return this.toWithAuthor(comment);
  }

  private toWithAuthor(comment: StoredComment): CommentWithAuthor {
    const { seq: _seq, ...record } = comment;
    return { ...record, author: this.db.authorOf(comment.userId) };
  }

  async findById(id: string): Promise<CommentRecord | null> {
    const comment = this.db.comments.get(id);
    if (!comment) return null;
    const { seq: _seq, ...record } = comment;
    return record;
  }

  async findByPost(
    postId: string,
    args: { limit: number; cursor?: Cursor | null },
  ): Promise<CommentWithAuthor[]> {
    let rows = [...this.db.comments.values()].filter((c) => c.postId === postId);
    rows.sort((a, b) => {
      const byDate = a.createdAt.getTime() - b.createdAt.getTime();
      return byDate !== 0 ? byDate : a.seq - b.seq;
    });
    if (args.cursor) {
      const cursorSeq = this.db.comments.get(args.cursor.id)?.seq ?? Number.MIN_SAFE_INTEGER;
      rows = rows.filter(
        (c) =>
          c.createdAt.getTime() > args.cursor!.createdAt.getTime() ||
          (c.createdAt.getTime() === args.cursor!.createdAt.getTime() && c.seq > cursorSeq),
      );
    }
    return rows.slice(0, args.limit).map((c) => this.toWithAuthor(c));
  }

  async delete(id: string): Promise<void> {
    this.db.comments.delete(id);
  }

  async countByPost(postId: string): Promise<number> {
    return [...this.db.comments.values()].filter((c) => c.postId === postId).length;
  }
}

class FakeTemplateRepository implements TemplateRepository {
  constructor(private readonly db: FakeDb) {}

  async list(
    args: ListTemplatesArgs,
  ): Promise<{ templates: TemplateRecord[]; total: number }> {
    let rows = [...this.db.templates.values()].filter((t) => t.isActive);
    if (args.category) rows = rows.filter((t) => t.category === args.category);
    if (args.search) {
      const needle = args.search.toLowerCase();
      rows = rows.filter((t) => t.name.toLowerCase().includes(needle));
    }
    rows.sort((a, b) =>
      a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1,
    );
    const total = rows.length;
    const start = (args.page - 1) * args.limit;
    return { templates: rows.slice(start, start + args.limit), total };
  }

  async findById(id: string): Promise<TemplateRecord | null> {
    return this.db.templates.get(id) ?? null;
  }

  async listCategories(): Promise<string[]> {
    const categories = new Set(
      [...this.db.templates.values()].filter((t) => t.isActive).map((t) => t.category),
    );
    return [...categories].sort();
  }
}

export class MockCloudinaryService implements CloudinaryService {
  uploads: { publicId: string; bytes: number; folder?: string }[] = [];
  deleteCalls: string[] = [];
  failUpload = false;
  failDelete = false;
  private counter = 0;

  async upload(buffer: Buffer, folder?: string): Promise<{ url: string; publicId: string }> {
    if (this.failUpload) {
      throw new AppError(502, 'Image upload failed. Please try again.');
    }
    this.counter += 1;
    const publicId = `memelab/posts/mock-${this.counter}`;
    this.uploads.push({ publicId, bytes: buffer.length, folder });
    return {
      url: `https://res.cloudinary.com/test/image/upload/${publicId}.jpg`,
      publicId,
    };
  }

  async delete(publicId: string): Promise<void> {
    this.deleteCalls.push(publicId);
    if (this.failDelete) throw new Error('Cloudinary unavailable (mock)');
  }
}

/** In-memory AI meme generation jobs. Mirrors the Prisma repo's claim semantics. */
export class FakeMemeGenerationJobRepository implements MemeGenerationJobRepository {
  jobs: MemeGenerationJobRecord[] = [];
  private seq = 0;

  async create(data: CreateMemeGenerationJobData): Promise<MemeGenerationJobRecord> {
    this.seq += 1;
    const now = new Date();
    const job: MemeGenerationJobRecord = {
      id: randomUUID(),
      trigger: data.trigger,
      status: 'QUEUED',
      discovered: 0,
      created: 0,
      updated: 0,
      expired: 0,
      candidates: 0,
      duplicates: 0,
      researched: 0,
      ideasGenerated: 0,
      ideasAccepted: 0,
      ideasRejected: 0,
      inputTokens: 0,
      outputTokens: 0,
      generated: 0,
      published: 0,
      rejected: 0,
      searchCalls: 0,
      llmCalls: 0,
      imageCalls: 0,
      estCostUsd: 0,
      error: null,
      lockedBy: null,
      lockExpiresAt: null,
      startedAt: null,
      finishedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.push(job);
    return { ...job };
  }

  async findById(id: string): Promise<MemeGenerationJobRecord | null> {
    const job = this.jobs.find((j) => j.id === id);
    return job ? { ...job } : null;
  }

  async findActive(): Promise<MemeGenerationJobRecord | null> {
    const job = this.jobs.find((j) => j.status === 'QUEUED' || j.status === 'RUNNING');
    return job ? { ...job } : null;
  }

  async listRecent(limit: number): Promise<MemeGenerationJobRecord[]> {
    return [...this.jobs].reverse().slice(0, limit).map((j) => ({ ...j }));
  }

  async countByStatus(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const job of this.jobs) counts[job.status] = (counts[job.status] ?? 0) + 1;
    return counts;
  }

  async countCreatedSince(since: Date): Promise<number> {
    return this.jobs.filter((j) => j.createdAt.getTime() >= since.getTime()).length;
  }

  async claimNext(
    lockedBy: string,
    lockExpiresAt: Date,
    now: Date,
  ): Promise<MemeGenerationJobRecord | null> {
    // Mirror PrismaMemeGenerationJobRepository: global single-flight.
    const liveRunning = this.jobs.find(
      (j) =>
        j.status === 'RUNNING' &&
        j.lockExpiresAt !== null &&
        j.lockExpiresAt >= now &&
        j.lockedBy !== lockedBy,
    );
    if (liveRunning) return null;

    const candidate = this.jobs.find(
      (j) =>
        j.status === 'QUEUED' ||
        (j.status === 'RUNNING' && j.lockExpiresAt !== null && j.lockExpiresAt < now),
    );
    if (!candidate) return null;
    if (
      candidate.lockedBy !== null &&
      candidate.lockedBy !== lockedBy &&
      candidate.lockExpiresAt !== null &&
      candidate.lockExpiresAt >= now
    ) {
      return null;
    }
    candidate.status = 'RUNNING';
    candidate.lockedBy = lockedBy;
    candidate.lockExpiresAt = lockExpiresAt;
    candidate.startedAt ??= now;
    candidate.error = null;
    candidate.updatedAt = new Date();
    return { ...candidate };
  }

  async update(
    id: string,
    data: Partial<MemeGenerationJobRecord>,
  ): Promise<MemeGenerationJobRecord> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new Error(`job not found: ${id}`);
    Object.assign(job, data);
    job.updatedAt = new Date();
    return { ...job };
  }

  async releaseLock(id: string): Promise<void> {
    const job = this.jobs.find((j) => j.id === id);
    if (job) {
      job.lockedBy = null;
      job.lockExpiresAt = null;
    }
  }
}

/** In-memory trend research rows keyed by candidate (upsert semantics). */
export class FakeTrendResearchRepository implements TrendResearchRepository {
  rows: TrendResearchRecord[] = [];

  async upsertByCandidate(data: UpsertTrendResearchData): Promise<TrendResearchRecord> {
    const existing = this.rows.find((r) => r.candidateId === data.candidateId);
    if (existing) {
      Object.assign(existing, data, { updatedAt: new Date() });
      return { ...existing };
    }
    const now = new Date();
    const row: TrendResearchRecord = {
      id: randomUUID(),
      candidateId: data.candidateId,
      jobId: data.jobId ?? null,
      status: data.status ?? 'RESEARCHED',
      summary: data.summary,
      verifiedFacts: data.verifiedFacts,
      sources: data.sources,
      evidenceUrls: data.evidenceUrls,
      fabricatedRefs: data.fabricatedRefs,
      region: data.region ?? null,
      language: data.language ?? null,
      category: data.category ?? null,
      confidence: data.confidence,
      memePotential: data.memePotential,
      isMemeWorthy: data.isMemeWorthy,
      opportunityScore: data.opportunityScore ?? null,
      rejectionReasons: data.rejectionReasons ?? null,
      provider: data.provider ?? null,
      model: data.model ?? null,
      searchCalls: data.searchCalls,
      llmCalls: data.llmCalls,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.push(row);
    return { ...row };
  }

  async findByCandidateId(candidateId: string): Promise<TrendResearchRecord | null> {
    const row = this.rows.find((r) => r.candidateId === candidateId);
    return row ? { ...row } : null;
  }

  async findByJobId(jobId: string): Promise<TrendResearchRecord[]> {
    return this.rows.filter((r) => r.jobId === jobId).map((r) => ({ ...r }));
  }
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

/** In-memory meme ideas keyed by (researchId, dedupeKey) upsert semantics. */
export class FakeMemeIdeaRepository implements MemeIdeaRepository {
  rows: MemeIdeaRecord[] = [];
  /** When set, upserts for this exact title throw (partial-failure tests). */
  failOnTitle: string | null = null;

  async upsertByDedupeKey(data: UpsertMemeIdeaData): Promise<MemeIdeaRecord> {
    if (this.failOnTitle !== null && data.title === this.failOnTitle) {
      throw new Error('db unavailable for idea (mock)');
    }
    const existing = this.rows.find(
      (r) => r.researchId === data.researchId && r.dedupeKey === data.dedupeKey,
    );
    if (existing) {
      Object.assign(existing, data, { updatedAt: new Date() });
      return { ...existing };
    }
    const now = new Date();
    const row: MemeIdeaRecord = {
      id: randomUUID(),
      jobId: data.jobId ?? null,
      status: data.status,
      rejectionReasons: data.rejectionReasons ?? null,
      provider: data.provider ?? null,
      model: data.model ?? null,
      inputTokens: data.inputTokens ?? null,
      outputTokens: data.outputTokens ?? null,
      createdAt: now,
      updatedAt: now,
      sourceTrendId: data.sourceTrendId,
      researchId: data.researchId,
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
      qualityScores: data.qualityScores,
      dedupeKey: data.dedupeKey,
    };
    this.rows.push(row);
    return { ...row };
  }

  async findById(id: string): Promise<MemeIdeaRecord | null> {
    const row = this.rows.find((r) => r.id === id);
    return row ? { ...row } : null;
  }

  async findByCandidateId(candidateId: string): Promise<MemeIdeaRecord[]> {
    return this.rows.filter((r) => r.sourceTrendId === candidateId).map((r) => ({ ...r }));
  }

  async findAcceptedByCandidateId(candidateId: string): Promise<MemeIdeaRecord[]> {
    return this.rows
      .filter((r) => r.sourceTrendId === candidateId && r.status === 'ACCEPTED')
      .map((r) => ({ ...r }));
  }

  async listRecent(args: { limit: number; status?: string }): Promise<MemeIdeaRecord[]> {
    return [...this.rows]
      .reverse()
      .filter((r) => !args.status || r.status === args.status)
      .slice(0, args.limit)
      .map((r) => ({ ...r }));
  }
}

/** In-memory generated memes keyed by ideaId (upsert semantics). */
export class FakeGeneratedMemeRepository implements GeneratedMemeRepository {
  rows: GeneratedMemeRecord[] = [];
  events: GeneratedMemeEventRecord[] = [];
  /** When set, upserts for this ideaId throw (persistence-failure tests). */
  failOnIdeaId: string | null = null;
  /** When true, completePublish throws (publish-compensation tests). */
  failCompletePublish = false;

  async upsertByIdeaId(data: UpsertGeneratedMemeData): Promise<GeneratedMemeRecord> {
    if (this.failOnIdeaId !== null && data.ideaId === this.failOnIdeaId) {
      throw new Error('db unavailable for generated meme (mock)');
    }
    const existing = this.rows.find((r) => r.ideaId === data.ideaId);
    if (existing) {
      Object.assign(existing, data, {
        jobId: data.jobId ?? null,
        templateId: data.templateId ?? null,
        reviewReason: null,
        reviewedBy: null,
        reviewedAt: null,
        postId: null,
        publishedBy: null,
        publishedAt: null,
        updatedAt: new Date(),
      });
      return { ...existing };
    }
    const now = new Date();
    const row: GeneratedMemeRecord = {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      reviewReason: null,
      reviewedBy: null,
      reviewedAt: null,
      postId: null,
      publishedBy: null,
      publishedAt: null,
      ideaId: data.ideaId,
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
      qualityScores: data.qualityScores,
      rejectionReasons: data.rejectionReasons ?? null,
    };
    this.rows.push(row);
    return { ...row };
  }

  async findById(id: string): Promise<GeneratedMemeRecord | null> {
    const row = this.rows.find((r) => r.id === id);
    return row ? { ...row } : null;
  }

  async findByIdeaId(ideaId: string): Promise<GeneratedMemeRecord | null> {
    const row = this.rows.find((r) => r.ideaId === ideaId);
    return row ? { ...row } : null;
  }

  async findByImageHash(imageHash: string): Promise<GeneratedMemeRecord | null> {
    const row = this.rows.find((r) => r.imageHash === imageHash);
    return row ? { ...row } : null;
  }

  async listRecent(args: { limit: number; status?: string }): Promise<GeneratedMemeRecord[]> {
    return [...this.rows]
      .reverse()
      .filter((r) => !args.status || r.status === args.status)
      .slice(0, args.limit)
      .map((r) => ({ ...r }));
  }

  async updateReview(
    id: string,
    data: { status: string; reviewedBy: string | null; reviewedAt: Date; reviewReason?: string | null },
  ): Promise<GeneratedMemeRecord> {
    const row = this.rows.find((r) => r.id === id);
    if (!row) throw new Error(`generated meme not found: ${id}`);
    row.status = data.status;
    row.reviewedBy = data.reviewedBy;
    row.reviewedAt = data.reviewedAt;
    if (data.reviewReason !== undefined) row.reviewReason = data.reviewReason;
    row.updatedAt = new Date();
    return { ...row };
  }

  // Synchronous bodies below mirror the Prisma conditional-update atomicity:
  // there is no await between check and mutate, so concurrent claims in the
  // same process cannot both win.
  async claimForPublish(id: string, staleBefore?: Date): Promise<boolean> {
    const row = this.rows.find((r) => r.id === id);
    if (!row || row.postId) return false;
    const claimable =
      row.status === 'APPROVED' ||
      (row.status === 'PUBLISHING' && !!staleBefore && row.updatedAt.getTime() < staleBefore.getTime());
    if (!claimable) return false;
    row.status = 'PUBLISHING';
    row.updatedAt = new Date();
    return true;
  }

  async completePublish(
    id: string,
    data: { postId: string; publishedBy: string | null; publishedAt: Date },
  ): Promise<GeneratedMemeRecord | null> {
    if (this.failCompletePublish) throw new Error('db unavailable on publish link (mock)');
    const row = this.rows.find((r) => r.id === id);
    if (!row || row.status !== 'PUBLISHING' || row.postId) return null;
    row.status = 'PUBLISHED';
    row.postId = data.postId;
    row.publishedBy = data.publishedBy;
    row.publishedAt = data.publishedAt;
    row.updatedAt = new Date();
    return { ...row };
  }

  async releasePublishClaim(id: string): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (row && row.status === 'PUBLISHING') {
      row.status = 'APPROVED';
      row.updatedAt = new Date();
    }
  }

  async recordEvent(data: CreateGeneratedMemeEventData): Promise<GeneratedMemeEventRecord> {
    const event: GeneratedMemeEventRecord = {
      id: randomUUID(),
      generatedMemeId: data.generatedMemeId,
      actorId: data.actorId,
      action: data.action,
      reason: data.reason ?? null,
      postId: data.postId ?? null,
      createdAt: new Date(),
    };
    this.events.push(event);
    return { ...event };
  }

  async listEvents(generatedMemeId: string): Promise<GeneratedMemeEventRecord[]> {
    return this.events.filter((e) => e.generatedMemeId === generatedMemeId).map((e) => ({ ...e }));
  }
}

/** In-memory performance snapshots keyed by (postId, windowStart). */
export class FakeMemePerformanceRepository implements MemePerformanceRepository {
  rows: MemePerformanceSnapshotRecord[] = [];
  /** When true, upserts throw (DB-failure tests). */
  failUpsert = false;

  async upsertSnapshot(data: UpsertMemePerformanceSnapshotData): Promise<MemePerformanceSnapshotRecord> {
    if (this.failUpsert) throw new Error('db unavailable for snapshot (mock)');
    const existing = this.rows.find(
      (r) => r.postId === data.postId && r.windowStart.getTime() === data.windowStart.getTime(),
    );
    if (existing) {
      Object.assign(existing, {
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
        updatedAt: new Date(),
      });
      return { ...existing };
    }
    const now = new Date();
    const row: MemePerformanceSnapshotRecord = {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      generatedMemeId: data.generatedMemeId,
      ideaId: data.ideaId,
      postId: data.postId,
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
      windowStart: data.windowStart,
      capturedAt: data.capturedAt,
    };
    this.rows.push(row);
    return { ...row };
  }

  async listByGeneratedMemeId(generatedMemeId: string): Promise<MemePerformanceSnapshotRecord[]> {
    return this.rows
      .filter((r) => r.generatedMemeId === generatedMemeId)
      .sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime())
      .map((r) => ({ ...r }));
  }

  async listRecent(args: { limit: number }): Promise<MemePerformanceSnapshotRecord[]> {
    return [...this.rows]
      .sort((a, b) => b.capturedAt.getTime() - a.capturedAt.getTime())
      .slice(0, args.limit)
      .map((r) => ({ ...r }));
  }
}

/** Canned Tavily search hits spanning two domains with fresh dates. */
export const FAKE_SEARCH_RESULTS: WebSearchResult[] = [
  { title: 'Pushpa 2 trailer breakdown', url: 'https://example-a.com/pushpa-trailer', snippet: 'Fans are recreating the iconic scenes.', publishedDate: daysAgoIso(1), score: 0.9 },
  { title: 'Pushpa 2 meme templates explained', url: 'https://example-b.com/pushpa-memes', snippet: 'The template format explained with examples.', publishedDate: daysAgoIso(2), score: 0.8 },
  { title: 'Pushpa 2 viral moments', url: 'https://example-a.com/pushpa-viral', snippet: 'Viral moments from the trailer.', publishedDate: daysAgoIso(3), score: 0.7 },
  { title: 'Indian meme culture roundup', url: 'https://example-b.com/meme-roundup', snippet: 'Roundup of this week in Indian memes.', publishedDate: daysAgoIso(1), score: 0.6 },
];

export class MockWebSearchClient implements WebSearchClient {
  results: WebSearchResult[] = [...FAKE_SEARCH_RESULTS];
  calls: Array<{ query: string; options?: WebSearchOptions }> = [];
  fail = false;

  async search(query: string, options?: WebSearchOptions): Promise<WebSearchResult[]> {
    this.calls.push({ query, options });
    if (this.fail) throw new Error('Tavily search unavailable (mock)');
    return [...this.results];
  }
}

export class MockWebExtractClient implements WebExtractClient {
  calls: string[][] = [];
  fail = false;

  async extract(urls: string[]) {
    this.calls.push([...urls]);
    if (this.fail) throw new Error('Tavily extract unavailable (mock)');
    return urls.map((url) => ({
      url,
      title: `Extracted: ${url}`,
      content: `Extracted body for ${url}. Fans discuss the format widely.`,
      publishedDate: daysAgoIso(1),
    }));
  }
}

/** LLM stub: tests override `handler` for per-candidate canned syntheses. */
export class MockLlmProvider implements LlmProvider {
  readonly id = 'mock';
  readonly model = 'mock-1';
  calls: ResearchSynthesisInput[] = [];
  fail = false;
  handler: (input: ResearchSynthesisInput) => ResearchSynthesis = (input) => ({
    summary: 'A trending format with active fan discussion.',
    verifiedFacts: ['Fans are actively sharing the format.', 'Multiple pages document the trend.'],
    citedSources: input.evidence.slice(0, 2).map((e) => ({
      url: e.url,
      title: e.title,
      publishedAt: e.publishedDate,
    })),
    region: 'IN',
    language: 'en',
    category: 'Bollywood',
    confidence: 0.9,
    memePotential: 0.9,
    isMemeWorthy: true,
    explanation: 'Active meme format per evidence.',
  });

  async synthesizeResearch(input: ResearchSynthesisInput): Promise<ResearchSynthesis> {
    this.calls.push(input);
    if (this.fail) throw new Error('LLM unavailable (mock)');
    return this.handler(input);
  }

  ideationCalls: IdeationInput[] = [];
  ideationFail = false;
  ideationHandler: (input: IdeationInput) => IdeationOutput = (input) => ({
    inputTokens: 120,
    outputTokens: 80,
    ideas: [
      {
        title: `${input.candidate.name} loop pe`,
        caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
        setup: 'Friends watch the trailer together and replay the same scene',
        punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
        format: 'POV reaction',
        targetAudience: 'Students and Bollywood fans',
        language: 'hinglish',
        humorStyle: 'relatable exaggeration',
        confidence: 0.85,
      },
      {
        title: `${input.candidate.name} interval twist`,
        caption: 'Interval ke baad bhi trailer wala scene dimaag mein ghum raha hai',
        setup: 'The trailer moment stays stuck in everyone head at interval',
        punchline: 'Interval mein popcorn khaya, lekin dimaag abhi bhi trailer pe hi atka hai',
        format: 'Interval joke',
        targetAudience: 'Bollywood audiences',
        language: 'hinglish',
        humorStyle: 'self aware',
        confidence: 0.8,
      },
      {
        title: `${input.candidate.name} replay count`,
        caption: 'Teen baar replay kiya, phir bhi wahi wala expression yaad aa raha hai',
        setup: 'Nobody admits how many times they replayed the trailer scene',
        punchline: 'Replay count teen ho gaya aur expression abhi bhi screen pe atka hai',
        format: 'Replay confession',
        targetAudience: 'General meme audience',
        language: 'hinglish',
        humorStyle: 'confessional',
        confidence: 0.78,
      },
    ].slice(0, input.count),
  });

  async generateIdeas(input: IdeationInput): Promise<IdeationOutput> {
    this.ideationCalls.push(input);
    if (this.ideationFail) throw new Error('LLM ideation unavailable (mock quota)');
    return this.ideationHandler(input);
  }
}

export interface TestContext {
  app: ReturnType<typeof createApp>;
  db: FakeDb;
  cloudinary: MockCloudinaryService;
  aiJobs: FakeMemeGenerationJobRepository;
  trendResearch: FakeTrendResearchRepository;
  memeIdeas: FakeMemeIdeaRepository;
  generatedMemes: FakeGeneratedMemeRepository;
  memePerformance: FakeMemePerformanceRepository;
  config: AppConfig;
}

export interface BuildTestAppOverrides {
  adminEmails?: string[];
  aiMemeRunner?: AiMemeRunner;
}

export function buildTestApp(overrides: BuildTestAppOverrides = {}): TestContext {
  const config: AppConfig = {
    ...loadConfig({
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-at-least-32-characters-long',
      FRONTEND_URL: 'http://localhost:5173',
      DATABASE_URL: 'postgresql://memelab:memelab@localhost:55432/memelab_test',
    } as NodeJS.ProcessEnv),
    bcryptRounds: 4,
    rateLimits: { globalMax: 100_000, authMax: 100_000, windowMs: 60_000 },
    cookie: { name: 'access_token', secure: false, sameSite: 'lax' },
    ...(overrides.adminEmails ? { adminEmails: overrides.adminEmails } : {}),
  };

  const db = new FakeDb();
  const cloudinary = new MockCloudinaryService();
  const aiJobs = new FakeMemeGenerationJobRepository();
  const trendResearch = new FakeTrendResearchRepository();
  const memeIdeas = new FakeMemeIdeaRepository();
  const generatedMemes = new FakeGeneratedMemeRepository();
  const memePerformance = new FakeMemePerformanceRepository();
  const deps: AppDependencies = {
    users: new FakeUserRepository(db),
    posts: new FakePostRepository(db),
    likes: new FakeLikeRepository(db),
    comments: new FakeCommentRepository(db),
    templates: new FakeTemplateRepository(db),
    cloudinary,
    aiMemeJobs: aiJobs,
    trendResearch,
    memeIdeas,
    generatedMemes,
    memePerformance,
    aiMemeRunner:
      overrides.aiMemeRunner ??
      (async () => ({
        discovered: 2,
        created: 1,
        updated: 1,
        expired: 0,
        candidates: 2,
        duplicates: 0,
      })),
  };

  return { app: createApp(deps, { config }), db, cloudinary, aiJobs, trendResearch, memeIdeas, generatedMemes, memePerformance, config };
}

export type TestAgent = ReturnType<typeof request.agent>;

export function agentFor(ctx: TestContext): TestAgent {
  return request.agent(ctx.app);
}

let userCounter = 0;

export interface RegisteredUser {
  agent: TestAgent;
  user: { id: string; username: string; displayName: string };
  email: string;
  password: string;
  username: string;
}

export async function registerUser(
  ctx: TestContext,
  overrides: { username?: string; email?: string; password?: string; displayName?: string } = {},
): Promise<RegisteredUser> {
  userCounter += 1;
  const username = overrides.username ?? `user_${userCounter}`;
  const email = overrides.email ?? `user${userCounter}@example.com`;
  const password = overrides.password ?? 'Str0ng!pass1';
  const agent = agentFor(ctx);
  const res = await agent.post('/api/v1/auth/register').send({
    username,
    email,
    password,
    displayName: overrides.displayName ?? username,
  });
  if (res.status !== 201) {
    throw new Error(`registerUser failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { agent, user: res.body.data.user, email, password, username };
}

export async function createTextPost(
  agent: TestAgent,
  content: string,
): Promise<{ id: string; [key: string]: unknown }> {
  const res = await agent.post('/api/v1/posts').field('type', 'TEXT').field('content', content);
  if (res.status !== 201) {
    throw new Error(`createTextPost failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.post;
}

export async function makePngBuffer(): Promise<Buffer> {
  return sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 255, g: 80, b: 80 } },
  })
    .png()
    .toBuffer();
}
