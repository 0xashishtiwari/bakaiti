export type PostType = 'MEME' | 'TEXT';

export interface AuthUser {
  id: string;
  username: string;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** True when the user's email is listed in ADMIN_EMAILS (session payloads). */
  isAdmin?: boolean;
}

/** Internal user record — never serialized directly to clients. */
export interface UserRecord extends PublicUser {
  email: string;
  passwordHash: string;
}

export interface PostRecord {
  id: string;
  userId: string;
  type: PostType;
  content: string;
  imageUrl: string | null;
  imagePublicId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PostWithAuthor extends PostRecord {
  author: PublicUser;
  likeCount: number;
  commentCount: number;
}

export interface CommentRecord {
  id: string;
  userId: string;
  postId: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CommentWithAuthor extends CommentRecord {
  author: PublicUser;
}

export interface TemplateRecord {
  id: string;
  name: string;
  imageUrl: string;
  imagePublicId: string | null;
  category: string;
  isActive: boolean;
  source?: string | null;
  sourceUrl?: string | null;
  attribution?: string | null;
  region?: string | null;
  trendDate?: Date | null;
  trendScore?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Cursor {
  createdAt: Date;
  id: string;
}

export interface CreateUserData {
  username: string;
  email: string;
  passwordHash: string;
  displayName: string;
  avatarUrl?: string | null;
  bio?: string | null;
}

export interface UpdateUserData {
  username?: string;
  displayName?: string;
  avatarUrl?: string | null;
  bio?: string | null;
}

export interface CreatePostData {
  userId: string;
  type: PostType;
  content: string;
  imageUrl: string | null;
  imagePublicId: string | null;
}

export interface UpdatePostData {
  type?: PostType;
  content?: string;
  imageUrl?: string | null;
  imagePublicId?: string | null;
}

export interface CreateCommentData {
  userId: string;
  postId: string;
  content: string;
}

export interface ListTemplatesArgs {
  search?: string;
  category?: string;
  section?: string;
  page: number;
  limit: number;
}

/* ------------------------------------------------------------------ */
/* Repository contracts (Prisma implementations live in each module)   */
/* ------------------------------------------------------------------ */

export interface UserRepository {
  create(data: CreateUserData): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
  findByUsername(username: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  update(id: string, data: UpdateUserData): Promise<UserRecord>;
}

export interface PostRepository {
  create(data: CreatePostData): Promise<PostRecord>;
  findById(id: string): Promise<PostRecord | null>;
  findByIdWithAuthor(id: string): Promise<PostWithAuthor | null>;
  /** Newest-first feed with keyset (cursor) pagination. */
  findFeed(args: {
    limit: number;
    cursor?: Cursor | null;
    authorId?: string;
  }): Promise<PostWithAuthor[]>;
  /** Recent posts with engagement counts, for the trending ranking. */
  findRecentWithEngagement(since: Date): Promise<PostWithAuthor[]>;
  update(id: string, data: UpdatePostData): Promise<PostRecord>;
  delete(id: string): Promise<void>;
}

export interface LikeRepository {
  create(userId: string, postId: string): Promise<void>;
  delete(userId: string, postId: string): Promise<void>;
  exists(userId: string, postId: string): Promise<boolean>;
  countByPost(postId: string): Promise<number>;
  findLikedPostIds(userId: string, postIds: string[]): Promise<Set<string>>;
}

export interface CommentRepository {
  create(data: CreateCommentData): Promise<CommentWithAuthor>;
  findById(id: string): Promise<CommentRecord | null>;
  /** Oldest-first comment listing with keyset (cursor) pagination. */
  findByPost(
    postId: string,
    args: { limit: number; cursor?: Cursor | null },
  ): Promise<CommentWithAuthor[]>;
  delete(id: string): Promise<void>;
  countByPost(postId: string): Promise<number>;
}

export interface TemplateRepository {
  list(args: ListTemplatesArgs): Promise<{ templates: TemplateRecord[]; total: number }>;
  findById(id: string): Promise<TemplateRecord | null>;
  listCategories(): Promise<string[]>;
}

/* ------------------------- AI meme engine ------------------------- */

export type MemeGenerationJobStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'WAITING_APPROVAL'
  | 'COMPLETED'
  | 'FAILED';

export interface MemeGenerationJobRecord {
  id: string;
  trigger: string;
  status: MemeGenerationJobStatus;
  discovered: number;
  created: number;
  updated: number;
  expired: number;
  candidates: number;
  duplicates: number;
  researched: number;
  ideasGenerated: number;
  ideasAccepted: number;
  ideasRejected: number;
  inputTokens: number;
  outputTokens: number;
  generated: number;
  published: number;
  rejected: number;
  searchCalls: number;
  llmCalls: number;
  imageCalls: number;
  estCostUsd: number;
  error: string | null;
  lockedBy: string | null;
  lockExpiresAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMemeGenerationJobData {
  trigger: string;
}

export interface UpdateMemeGenerationJobData {
  status?: MemeGenerationJobStatus;
  discovered?: number;
  created?: number;
  updated?: number;
  expired?: number;
  candidates?: number;
  duplicates?: number;
  researched?: number;
  ideasGenerated?: number;
  ideasAccepted?: number;
  ideasRejected?: number;
  inputTokens?: number;
  outputTokens?: number;
  generated?: number;
  published?: number;
  rejected?: number;
  searchCalls?: number;
  llmCalls?: number;
  imageCalls?: number;
  estCostUsd?: number;
  error?: string | null;
  lockedBy?: string | null;
  lockExpiresAt?: Date | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
}

export interface MemeGenerationJobRepository {
  create(data: CreateMemeGenerationJobData): Promise<MemeGenerationJobRecord>;
  findById(id: string): Promise<MemeGenerationJobRecord | null>;
  /** QUEUED job or RUNNING job whose lock has expired, oldest first. */
  findActive(): Promise<MemeGenerationJobRecord | null>;
  listRecent(limit: number): Promise<MemeGenerationJobRecord[]>;
  countByStatus(): Promise<Record<string, number>>;
  /** Jobs created at/after `since` (daily-cap enforcement, Phase 7). */
  countCreatedSince(since: Date): Promise<number>;
  /**
   * Atomically claim the oldest QUEUED job (or reclaim a RUNNING job whose
   * lock expired): conditional updateMany on the lock fields, so two
   * coordinators can never both win the same job.
   */
  claimNext(
    lockedBy: string,
    lockExpiresAt: Date,
    now: Date,
  ): Promise<MemeGenerationJobRecord | null>;
  update(id: string, data: UpdateMemeGenerationJobData): Promise<MemeGenerationJobRecord>;
  releaseLock(id: string): Promise<void>;
}

/* ---------------------- AI meme research ---------------------- */

export interface CitedSource {
  url: string;
  title: string;
  publishedAt: string | null;
}

export interface TrendResearchRecord {
  id: string;
  candidateId: string;
  jobId: string | null;
  status: string;
  summary: string;
  verifiedFacts: string[];
  sources: CitedSource[];
  evidenceUrls: string[];
  fabricatedRefs: boolean;
  region: string | null;
  language: string | null;
  category: string | null;
  confidence: number;
  memePotential: number;
  isMemeWorthy: boolean;
  opportunityScore: number | null;
  rejectionReasons: string[] | null;
  provider: string | null;
  model: string | null;
  searchCalls: number;
  llmCalls: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertTrendResearchData {
  candidateId: string;
  jobId?: string | null;
  status?: string;
  summary: string;
  verifiedFacts: string[];
  sources: CitedSource[];
  evidenceUrls: string[];
  fabricatedRefs: boolean;
  region?: string | null;
  language?: string | null;
  category?: string | null;
  confidence: number;
  memePotential: number;
  isMemeWorthy: boolean;
  opportunityScore?: number | null;
  rejectionReasons?: string[] | null;
  provider?: string | null;
  model?: string | null;
  searchCalls: number;
  llmCalls: number;
}

export interface TrendResearchRepository {
  upsertByCandidate(data: UpsertTrendResearchData): Promise<TrendResearchRecord>;
  findByCandidateId(candidateId: string): Promise<TrendResearchRecord | null>;
  findByJobId(jobId: string): Promise<TrendResearchRecord[]>;
}

/* ------------------------- AI meme ideation ------------------------- */

export interface IdeaQualityScores {
  relevance: number;
  originality: number;
  humor: number;
  clarity: number;
  culturalSuitability: number;
  overall: number;
  /** Phase 3.1: deterministic language-label consistency (0..1). */
  languageConsistency?: number;
  /** Phase 3.1: non-rejecting review flags for borderline ideas. */
  flags?: string[];
}

export interface MemeIdeaRecord {
  id: string;
  sourceTrendId: string;
  researchId: string;
  jobId: string | null;
  title: string;
  caption: string;
  setup: string;
  punchline: string;
  format: string;
  targetAudience: string;
  language: string;
  humorStyle: string;
  contextSummary: string;
  confidence: number;
  status: string;
  qualityScores: IdeaQualityScores;
  rejectionReasons: string[] | null;
  dedupeKey: string;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertMemeIdeaData {
  sourceTrendId: string;
  researchId: string;
  jobId?: string | null;
  title: string;
  caption: string;
  setup: string;
  punchline: string;
  format: string;
  targetAudience: string;
  language: string;
  humorStyle: string;
  contextSummary: string;
  confidence: number;
  status: string;
  qualityScores: IdeaQualityScores;
  rejectionReasons?: string[] | null;
  dedupeKey: string;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
}

export interface MemeIdeaRepository {
  upsertByDedupeKey(data: UpsertMemeIdeaData): Promise<MemeIdeaRecord>;
  findById(id: string): Promise<MemeIdeaRecord | null>;
  findByCandidateId(candidateId: string): Promise<MemeIdeaRecord[]>;
  findAcceptedByCandidateId(candidateId: string): Promise<MemeIdeaRecord[]>;
  listRecent(args: { limit: number; status?: string }): Promise<MemeIdeaRecord[]>;
}

/* --------------------- AI meme image generation --------------------- */

export type GeneratedMemeQuality = Record<string, string | number | boolean>;

export interface GeneratedMemeRecord {
  id: string;
  ideaId: string;
  researchId: string;
  sourceTrendId: string;
  jobId: string | null;
  method: string;
  templateId: string | null;
  templateSource: string | null;
  templateSourceUrl: string | null;
  attribution: string | null;
  rightsStatus: string;
  rightsBasis: string | null;
  imageUrl: string | null;
  imagePublicId: string | null;
  width: number | null;
  height: number | null;
  format: string | null;
  imageHash: string | null;
  generationProvider: string | null;
  generationModel: string | null;
  status: string;
  qualityScores: GeneratedMemeQuality;
  rejectionReasons: string[] | null;
  reviewReason: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  postId: string | null;
  publishedBy: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** One admin audit-trail entry for a generated meme (Phase 5). */
export interface GeneratedMemeEventRecord {
  id: string;
  generatedMemeId: string;
  actorId: string | null;
  action: string;
  reason: string | null;
  postId: string | null;
  createdAt: Date;
}

export interface CreateGeneratedMemeEventData {
  generatedMemeId: string;
  actorId: string | null;
  action: string;
  reason?: string | null;
  postId?: string | null;
}

export interface UpsertGeneratedMemeData {
  ideaId: string;
  researchId: string;
  sourceTrendId: string;
  jobId?: string | null;
  method: string;
  templateId?: string | null;
  templateSource?: string | null;
  templateSourceUrl?: string | null;
  attribution?: string | null;
  rightsStatus: string;
  rightsBasis?: string | null;
  imageUrl?: string | null;
  imagePublicId?: string | null;
  width?: number | null;
  height?: number | null;
  format?: string | null;
  imageHash?: string | null;
  generationProvider?: string | null;
  generationModel?: string | null;
  status: string;
  qualityScores: GeneratedMemeQuality;
  rejectionReasons?: string[] | null;
}

export interface GeneratedMemeRepository {
  upsertByIdeaId(data: UpsertGeneratedMemeData): Promise<GeneratedMemeRecord>;
  findById(id: string): Promise<GeneratedMemeRecord | null>;
  findByIdeaId(ideaId: string): Promise<GeneratedMemeRecord | null>;
  findByImageHash(imageHash: string): Promise<GeneratedMemeRecord | null>;
  listRecent(args: { limit: number; status?: string }): Promise<GeneratedMemeRecord[]>;
  updateReview(
    id: string,
    data: { status: string; reviewedBy: string | null; reviewedAt: Date; reviewReason?: string | null },
  ): Promise<GeneratedMemeRecord>;
  /**
   * Atomic publish claim: transitions APPROVED → PUBLISHING only when the
   * row is still APPROVED with no postId. Returns false when another
   * publisher already holds the claim (concurrent publish guard). With
   * `staleBefore`, a PUBLISHING row untouched since then (crashed
   * publisher) may be reclaimed the same way.
   */
  claimForPublish(id: string, staleBefore?: Date): Promise<boolean>;
  /** Links the created post and transitions PUBLISHING → PUBLISHED. */
  completePublish(
    id: string,
    data: { postId: string; publishedBy: string | null; publishedAt: Date },
  ): Promise<GeneratedMemeRecord | null>;
  /** Rolls a failed publication attempt back to APPROVED for safe retry. */
  releasePublishClaim(id: string): Promise<void>;
  recordEvent(data: CreateGeneratedMemeEventData): Promise<GeneratedMemeEventRecord>;
  listEvents(generatedMemeId: string): Promise<GeneratedMemeEventRecord[]>;
}

/* -------------------- AI meme performance snapshots -------------------- */

/**
 * One hourly engagement snapshot for an AI-published post. views/shares are
 * null when BAKAITI does not track them — unavailable is never zero.
 */
export interface MemePerformanceSnapshotRecord {
  id: string;
  generatedMemeId: string;
  ideaId: string;
  postId: string;
  researchId: string | null;
  sourceTrendId: string | null;
  category: string | null;
  format: string | null;
  language: string | null;
  humorStyle: string | null;
  likes: number;
  comments: number;
  views: number | null;
  shares: number | null;
  windowStart: Date;
  capturedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertMemePerformanceSnapshotData {
  generatedMemeId: string;
  ideaId: string;
  postId: string;
  researchId?: string | null;
  sourceTrendId?: string | null;
  category?: string | null;
  format?: string | null;
  language?: string | null;
  humorStyle?: string | null;
  likes: number;
  comments: number;
  views?: number | null;
  shares?: number | null;
  windowStart: Date;
  capturedAt: Date;
}

export interface MemePerformanceRepository {
  /** Upsert by (postId, windowStart): same-hour re-collection updates in place. */
  upsertSnapshot(data: UpsertMemePerformanceSnapshotData): Promise<MemePerformanceSnapshotRecord>;
  listByGeneratedMemeId(generatedMemeId: string): Promise<MemePerformanceSnapshotRecord[]>;
  /** Newest-first snapshots across all posts (bounded); callers dedupe per post. */
  listRecent(args: { limit: number }): Promise<MemePerformanceSnapshotRecord[]>;
}

export function toPublicUser(user: UserRecord, adminEmails: string[] = []): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    isAdmin: adminEmails.includes(user.email.toLowerCase()),
  };
}
