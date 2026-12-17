/**
 * Types mirroring the MemeLab backend contracts (Swagger: /api/docs on the
 * API, and the Zod schemas under memelab-api/src/modules). Dates arrive as
 * ISO strings over JSON.
 */

export interface ApiSuccess<T> {
  success: true;
  message: string;
  data: T;
}

export interface ApiFieldError {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  success: false;
  message: string;
  errors?: ApiFieldError[];
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  createdAt: string;
  updatedAt: string;
  /** True when the session user's email is allow-listed as an admin. */
  isAdmin?: boolean;
}

export type PostType = "MEME" | "TEXT";

export interface Post {
  id: string;
  type: PostType;
  content: string;
  imageUrl: string | null;
  createdAt: string;
  updatedAt: string;
  author: PublicUser;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
}

export interface TrendingPost extends Post {
  score: number;
}

/** Keyset (cursor) pagination used by feed, user posts and comments. */
export interface CursorPage<T, K extends string = string> {
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
  items: T[];
  key: K;
}

export interface PostListResult {
  posts: Post[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface CommentItem {
  id: string;
  postId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  /** The backend omits userId on comments; author.id is the ownership key. */
  author: PublicUser;
}

export interface CommentListResult {
  comments: CommentItem[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface TemplateItem {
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
  trendDate?: string | null;
  trendScore?: number | null;
  createdAt: string;
  updatedAt: string;
}

export type TemplateSection = "trending" | "new" | "india" | "global" | "classic";

export interface TrendTopic {
  id: string;
  name: string;
  category: string | null;
  region: string | null;
  source: string;
  trendDate: string;
  trendScore: number | null;
  /** Approved template to open in the editor; null while discovery-only. */
  templateId: string | null;
  hasTemplate: boolean;
}

export interface TrendCandidate {
  id: string;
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
  trendScore: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  templateId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Finished AI-generated meme image awaiting admin review (Phase 4). */
export interface GeneratedMeme {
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
  qualityScores: Record<string, string | number | boolean>;
  rejectionReasons: string[] | null;
  reviewReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  postId: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One admin audit-trail entry (approve / reject / note / publish). */
export interface GeneratedMemeEvent {
  id: string;
  generatedMemeId: string;
  actorId: string | null;
  action: string;
  reason: string | null;
  postId: string | null;
  createdAt: string;
}

/** Verified-research summary shown in the admin detail view. */
export interface ResearchDetail {
  id: string;
  status: string;
  summary: string;
  confidence: number;
  memePotential: number;
  category: string | null;
  language: string | null;
}

/** Source idea behind a generated meme (admin detail view). */
export interface MemeIdeaDetail {
  id: string;
  title: string;
  caption: string;
  setup: string;
  punchline: string;
  format: string;
  language: string;
  status: string;
  confidence: number;
  qualityScores: Record<string, string | number | boolean | string[] | undefined>;
  rejectionReasons: string[] | null;
}

/** One hourly engagement snapshot for an AI-published post (Phase 6). */
export interface MemePerformanceSnapshot {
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
  /** null = BAKAITI does not track this metric (never shown as zero). */
  views: number | null;
  shares: number | null;
  windowStart: string;
  capturedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface DimensionAggregate {
  key: string;
  posts: number;
  avgLikes: number;
  avgComments: number;
  avgEngagement: number;
  medianEngagement: number;
  lowSample: boolean;
}

export interface PerformanceDashboard {
  publishedMemes: number;
  snapshots: number;
  totalLikes: number;
  totalComments: number;
  avgEngagement: number;
  metricsAvailable: { likes: boolean; comments: boolean; views: boolean; shares: boolean };
  byFormat: DimensionAggregate[];
  byLanguage: DimensionAggregate[];
  byHumorStyle: DimensionAggregate[];
  byCategory: DimensionAggregate[];
  latestByPost: MemePerformanceSnapshot[];
}

/** Offset pagination used by templates and trending. */
export interface PageResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface TemplateListResult extends Omit<PageResult<TemplateItem>, "items"> {
  templates: TemplateItem[];
}

export interface TrendingResult extends Omit<PageResult<TrendingPost>, "items"> {
  posts: TrendingPost[];
}

export interface LikeResult {
  postId: string;
  liked: boolean;
  likeCount: number;
}

/* ------------------------------- inputs ------------------------------- */

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
  displayName?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface UpdateMeInput {
  username?: string;
  displayName?: string;
  bio?: string | null;
  avatarUrl?: string | null;
}

export interface CursorParams {
  limit?: number;
  cursor?: string;
}

export interface PageParams {
  page?: number;
  limit?: number;
}

export interface ListTemplatesParams extends PageParams {
  search?: string;
  category?: string;
  section?: TemplateSection;
}

export interface ListCandidatesParams extends PageParams {
  status?: string;
  category?: string;
  region?: string;
  search?: string;
}

export interface ApproveTrendInput {
  name?: string;
  category?: string;
  region?: "IN" | "GLOBAL";
  imageUrl?: string;
}

export interface CreatePostInput {
  type: PostType;
  content?: string;
  /** File/blob for MEME posts; forbidden by the backend for TEXT posts. */
  image?: File | Blob;
}

export interface UpdatePostInput {
  type?: PostType;
  content?: string;
  image?: File | Blob;
  removeImage?: boolean;
}

export interface CreateCommentInput {
  content: string;
}
