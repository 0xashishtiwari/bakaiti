import {
  toPublicUser,
  type Cursor,
  type LikeRepository,
  type PostRepository,
  type PublicUser,
  type UserRepository,
} from '../../types/domain';
import {
  ConflictError,
  NotFoundError,
  UniqueConstraintError,
} from '../../utils/errors';
import { encodeCursor } from '../../utils/pagination';
import { toPostResponse, type PostResponse } from '../posts/posts.service';
import type { UpdateMeInput } from './users.schema';

export interface UserPostsResult {
  posts: PostResponse[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export class UsersService {
  constructor(
    private readonly users: UserRepository,
    private readonly posts: PostRepository,
    private readonly likes: LikeRepository,
  ) {}

  async getByUsername(username: string): Promise<PublicUser> {
    const user = await this.users.findByUsername(username.toLowerCase());
    if (!user) throw new NotFoundError('User not found');
    return toPublicUser(user);
  }

  async updateMe(userId: string, input: UpdateMeInput): Promise<PublicUser> {
    if (input.username) {
      const existing = await this.users.findByUsername(input.username);
      if (existing && existing.id !== userId) {
        throw new ConflictError('Username already taken');
      }
    }
    try {
      const updated = await this.users.update(userId, {
        ...(input.username !== undefined ? { username: input.username } : {}),
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      });
      return toPublicUser(updated);
    } catch (err) {
      if (err instanceof UniqueConstraintError) {
        throw new ConflictError('Username already taken');
      }
      throw err;
    }
  }

  async listUserPosts(
    username: string,
    args: { limit: number; cursor?: Cursor | null },
    currentUserId?: string,
  ): Promise<UserPostsResult> {
    const user = await this.users.findByUsername(username.toLowerCase());
    if (!user) throw new NotFoundError('User not found');

    const rows = await this.posts.findFeed({
      limit: args.limit + 1,
      cursor: args.cursor ?? null,
      authorId: user.id,
    });
    const hasMore = rows.length > args.limit;
    const page = hasMore ? rows.slice(0, args.limit) : rows;
    const likedIds = currentUserId
      ? await this.likes.findLikedPostIds(
          currentUserId,
          page.map((p) => p.id),
        )
      : new Set<string>();
    const last = page[page.length - 1];

    return {
      posts: page.map((post) => toPostResponse(post, likedIds.has(post.id))),
      nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
      hasMore,
      limit: args.limit,
    };
  }
}
