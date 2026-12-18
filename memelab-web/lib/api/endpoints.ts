import { api, type RequestOptions } from "./client";
import type {
  ApproveTrendInput,
  CommentListResult,
  CreateCommentInput,
  CreatePostInput,
  CursorParams,
  GeneratedMeme,
  GeneratedMemeEvent,
  MemeIdeaDetail,
  MemePerformanceSnapshot,
  PerformanceDashboard,
  ResearchDetail,
  LikeResult,
  ListCandidatesParams,
  ListTemplatesParams,
  LoginInput,
  PageParams,
  Post,
  PostListResult,
  PublicUser,
  RegisterInput,
  TemplateItem,
  TemplateListResult,
  TrendCandidate,
  TrendTopic,
  TrendingResult,
  UpdateMeInput,
  UpdatePostInput,
} from "./types";

/**
 * Typed wrappers over the actual backend routes (base /api/v1).
 * Auth: public endpoints work without a cookie; cookie-protected ones
 * rely on the httpOnly `access_token` cookie sent via withCredentials.
 */

export const authApi = {
  register(input: RegisterInput): Promise<{ user: PublicUser }> {
    return api.post("/auth/register", input);
  },
  login(input: LoginInput): Promise<{ user: PublicUser }> {
    return api.post("/auth/login", input);
  },
  logout(): Promise<Record<string, never>> {
    return api.post("/auth/logout");
  },
  me(options?: RequestOptions): Promise<{ user: PublicUser }> {
    // 60s, not the instance-default 30s: on the free Render plan the API
    // sleeps when idle and the wake-up request can take well over 30s.
    return api.get("/auth/me", undefined, { timeout: 60_000, ...options });
  },
};

export const usersApi = {
  getByUsername(username: string, options?: RequestOptions): Promise<{ user: PublicUser }> {
    return api.get(`/users/${encodeURIComponent(username)}`, undefined, options);
  },
  updateMe(input: UpdateMeInput): Promise<{ user: PublicUser }> {
    return api.patch("/users/me", input);
  },
  listUserPosts(username: string, params: CursorParams = {}, options?: RequestOptions): Promise<PostListResult> {
    return api.get(`/users/${encodeURIComponent(username)}/posts`, { ...params }, options);
  },
};

function postFormData(input: CreatePostInput | UpdatePostInput, isUpdate: boolean): FormData {
  const form = new FormData();
  if (input.type !== undefined) form.append("type", input.type);
  if (input.content !== undefined) form.append("content", input.content);
  if (input.image !== undefined) {
    form.append("image", input.image, input.image instanceof File ? input.image.name : "meme.png");
  }
  if (isUpdate && "removeImage" in input && input.removeImage) {
    form.append("removeImage", "true");
  }
  return form;
}

export const postsApi = {
  list(params: CursorParams = {}, options?: RequestOptions): Promise<PostListResult> {
    return api.get("/posts", { ...params }, options);
  },
  getById(postId: string, options?: RequestOptions): Promise<{ post: Post }> {
    return api.get(`/posts/${encodeURIComponent(postId)}`, undefined, options);
  },
  create(input: CreatePostInput): Promise<{ post: Post }> {
    return api.post("/posts", postFormData(input, false));
  },
  update(postId: string, input: UpdatePostInput): Promise<{ post: Post }> {
    return api.patch(`/posts/${encodeURIComponent(postId)}`, postFormData(input, true));
  },
  remove(postId: string): Promise<{ id: string }> {
    return api.delete(`/posts/${encodeURIComponent(postId)}`);
  },
};

export const likesApi = {
  like(postId: string): Promise<LikeResult> {
    return api.post(`/posts/${encodeURIComponent(postId)}/like`);
  },
  unlike(postId: string): Promise<LikeResult> {
    return api.delete(`/posts/${encodeURIComponent(postId)}/like`);
  },
};

export const commentsApi = {
  list(postId: string, params: CursorParams = {}, options?: RequestOptions): Promise<CommentListResult> {
    return api.get(`/posts/${encodeURIComponent(postId)}/comments`, { ...params }, options);
  },
  create(postId: string, input: CreateCommentInput): Promise<{ comment: import("./types").CommentItem }> {
    return api.post(`/posts/${encodeURIComponent(postId)}/comments`, input);
  },
  remove(commentId: string): Promise<{ id: string }> {
    return api.delete(`/comments/${encodeURIComponent(commentId)}`);
  },
};

export const templatesApi = {
  list(params: ListTemplatesParams = {}, options?: RequestOptions): Promise<TemplateListResult> {
    return api.get("/templates", { ...params }, options);
  },
  categories(options?: RequestOptions): Promise<{ categories: string[] }> {
    return api.get("/templates/categories", undefined, options);
  },
  getById(templateId: string, options?: RequestOptions): Promise<{ template: TemplateItem }> {
    return api.get(`/templates/${encodeURIComponent(templateId)}`, undefined, options);
  },
};

export const trendingApi = {
  get(params: PageParams = {}, options?: RequestOptions): Promise<TrendingResult> {
    return api.get("/trending", { ...params }, options);
  },
};

/** Manual discovery now runs in the background (202); poll the list. */
export interface DiscoveryStarted {
  startedAt: string;
  status: "started" | "already_running";
}

export const trendsApi = {
  /** Public discovery topics (names only; assets require approval). */
  topics(limit = 10, options?: RequestOptions): Promise<{ topics: TrendTopic[] }> {
    return api.get("/trends", { limit }, options);
  },
  adminList(
    params: ListCandidatesParams = {},
    options?: RequestOptions,
  ): Promise<{ candidates: TrendCandidate[]; page: number; limit: number; total: number; totalPages: number }> {
    return api.get("/admin/trends", { ...params }, options);
  },
  discover(): Promise<DiscoveryStarted> {
    return api.post("/admin/trends/discover");
  },
  approve(trendId: string, input: ApproveTrendInput): Promise<{ template: TemplateItem }> {
    return api.post(`/admin/trends/${encodeURIComponent(trendId)}/approve`, input);
  },
  reject(trendId: string): Promise<{ candidate: TrendCandidate }> {
    return api.post(`/admin/trends/${encodeURIComponent(trendId)}/reject`);
  },
};

/** AI-generated memes awaiting admin approval (admin only; nothing auto-publishes). */
export const aiMemesApi = {
  listGenerated(
    params: { limit?: number; status?: string } = {},
    options?: RequestOptions,
  ): Promise<{ memes: GeneratedMeme[] }> {
    return api.get("/admin/ai-memes/generated", { ...params }, options);
  },
  getGenerated(
    memeId: string,
    options?: RequestOptions,
  ): Promise<{
    meme: GeneratedMeme;
    idea: MemeIdeaDetail | null;
    trend: TrendCandidate | null;
    research: ResearchDetail | null;
    events: GeneratedMemeEvent[];
  }> {
    return api.get(`/admin/ai-memes/generated/${encodeURIComponent(memeId)}`, undefined, options);
  },
  publishGenerated(memeId: string): Promise<{ meme: GeneratedMeme; post: Post }> {
    return api.post(`/admin/ai-memes/generated/${encodeURIComponent(memeId)}/publish`, {});
  },
  addGeneratedNote(memeId: string, note: string): Promise<{ event: GeneratedMemeEvent }> {
    return api.post(`/admin/ai-memes/generated/${encodeURIComponent(memeId)}/notes`, { note });
  },
  collectPerformance(): Promise<{ collected: number; posts: number; windowStart: string }> {
    return api.post("/admin/ai-memes/performance/collect", {});
  },
  getPerformanceDashboard(options?: RequestOptions): Promise<{ dashboard: PerformanceDashboard }> {
    return api.get("/admin/ai-memes/performance", undefined, options);
  },
  getGeneratedPerformance(
    memeId: string,
    options?: RequestOptions,
  ): Promise<{ meme: GeneratedMeme; snapshots: MemePerformanceSnapshot[] }> {
    return api.get(`/admin/ai-memes/generated/${encodeURIComponent(memeId)}/performance`, undefined, options);
  },
  approveGenerated(memeId: string, reason?: string): Promise<{ meme: GeneratedMeme }> {
    return api.post(`/admin/ai-memes/generated/${encodeURIComponent(memeId)}/approve`, reason ? { reason } : {});
  },
  rejectGenerated(memeId: string, reason?: string): Promise<{ meme: GeneratedMeme }> {
    return api.post(`/admin/ai-memes/generated/${encodeURIComponent(memeId)}/reject`, reason ? { reason } : {});
  },
};
