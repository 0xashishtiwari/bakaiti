import { Prisma, type PrismaClient } from '@prisma/client';
import type { LikeRepository } from '../../types/domain';
import { UniqueConstraintError } from '../../utils/errors';

export class PrismaLikeRepository implements LikeRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(userId: string, postId: string): Promise<void> {
    try {
      await this.prisma.like.create({ data: { userId, postId } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new UniqueConstraintError('Post already liked by this user');
      }
      throw err;
    }
  }

  async delete(userId: string, postId: string): Promise<void> {
    await this.prisma.like.deleteMany({ where: { userId, postId } });
  }

  async exists(userId: string, postId: string): Promise<boolean> {
    const like = await this.prisma.like.findUnique({
      where: { userId_postId: { userId, postId } },
      select: { id: true },
    });
    return like !== null;
  }

  async countByPost(postId: string): Promise<number> {
    return this.prisma.like.count({ where: { postId } });
  }

  async findLikedPostIds(userId: string, postIds: string[]): Promise<Set<string>> {
    if (postIds.length === 0) return new Set();
    const likes = await this.prisma.like.findMany({
      where: { userId, postId: { in: postIds } },
      select: { postId: true },
    });
    return new Set(likes.map((like) => like.postId));
  }
}
