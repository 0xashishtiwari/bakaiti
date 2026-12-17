import type { LikeRepository, PostRepository } from '../../types/domain';
import { NotFoundError, UniqueConstraintError } from '../../utils/errors';

export interface LikeResult {
  postId: string;
  liked: boolean;
  likeCount: number;
}

export class LikesService {
  constructor(
    private readonly likes: LikeRepository,
    private readonly posts: PostRepository,
  ) {}

  async like(userId: string, postId: string): Promise<LikeResult> {
    await this.assertPostExists(postId);
    try {
      await this.likes.create(userId, postId);
    } catch (err) {
      // Idempotent: the unique (userId, postId) constraint already
      // guarantees a single like per user even under concurrency.
      if (!(err instanceof UniqueConstraintError)) throw err;
    }
    return { postId, liked: true, likeCount: await this.likes.countByPost(postId) };
  }

  async unlike(userId: string, postId: string): Promise<LikeResult> {
    await this.assertPostExists(postId);
    await this.likes.delete(userId, postId);
    return { postId, liked: false, likeCount: await this.likes.countByPost(postId) };
  }

  private async assertPostExists(postId: string): Promise<void> {
    const post = await this.posts.findById(postId);
    if (!post) throw new NotFoundError('Post not found');
  }
}
