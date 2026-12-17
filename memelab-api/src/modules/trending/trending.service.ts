import type { LikeRepository, PostRepository } from '../../types/domain';
import { toPostResponse, type PostResponse } from '../posts/posts.service';
import type { TrendingInput } from './trending.schema';

export interface TrendingPostResponse extends PostResponse {
  score: number;
}

export interface TrendingResult {
  posts: TrendingPostResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Deterministic, engagement-based ranking *within MemeLab* (not an
 * internet-wide popularity measure):
 *
 *   score = (likes + 2 * comments) / (ageHours + 2)^1.5
 *
 * Comments weight double (they cost more effort than a like). The
 * denominator decays older posts. Ties break by createdAt desc, then
 * id asc, so results are stable for a given dataset and clock.
 */
export function computeTrendingScore(
  likeCount: number,
  commentCount: number,
  createdAt: Date,
  now: Date,
): number {
  const ageHours = Math.max(0, (now.getTime() - createdAt.getTime()) / 3_600_000);
  return (likeCount + 2 * commentCount) / Math.pow(ageHours + 2, 1.5);
}

export class TrendingService {
  constructor(
    private readonly posts: PostRepository,
    private readonly likes: LikeRepository,
    private readonly windowDays: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async getTrending(input: TrendingInput, currentUserId?: string): Promise<TrendingResult> {
    const now = this.now();
    const since = new Date(now.getTime() - this.windowDays * 24 * 60 * 60 * 1000);
    const candidates = await this.posts.findRecentWithEngagement(since);

    const scored = candidates
      .map((post) => ({
        post,
        score: computeTrendingScore(post.likeCount, post.commentCount, post.createdAt, now),
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const byDate = b.post.createdAt.getTime() - a.post.createdAt.getTime();
        if (byDate !== 0) return byDate;
        return a.post.id < b.post.id ? -1 : a.post.id > b.post.id ? 1 : 0;
      });

    const total = scored.length;
    const start = (input.page - 1) * input.limit;
    const pageItems = scored.slice(start, start + input.limit);

    const likedIds = currentUserId
      ? await this.likes.findLikedPostIds(
          currentUserId,
          pageItems.map((item) => item.post.id),
        )
      : new Set<string>();

    return {
      posts: pageItems.map(({ post, score }) => ({
        ...toPostResponse(post, likedIds.has(post.id)),
        score: Number(score.toFixed(6)),
      })),
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / input.limit)),
    };
  }
}
