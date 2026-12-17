import type { Prisma, PrismaClient, Comment } from '@prisma/client';
import type {
  CommentRepository,
  CommentWithAuthor,
  CreateCommentData,
  Cursor,
  CommentRecord as DomainCommentRecord,
} from '../../types/domain';

const authorSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  bio: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const commentInclude = { user: { select: authorSelect } } satisfies Prisma.CommentInclude;

type CommentWithAuthorRow = Prisma.CommentGetPayload<{ include: typeof commentInclude }>;

function toCommentRecord(comment: Comment): DomainCommentRecord {
  return {
    id: comment.id,
    userId: comment.userId,
    postId: comment.postId,
    content: comment.content,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  };
}

function toCommentWithAuthor(row: CommentWithAuthorRow): CommentWithAuthor {
  return {
    ...toCommentRecord(row),
    author: {
      id: row.user.id,
      username: row.user.username,
      displayName: row.user.displayName,
      avatarUrl: row.user.avatarUrl,
      bio: row.user.bio,
      createdAt: row.user.createdAt,
      updatedAt: row.user.updatedAt,
    },
  };
}

export class PrismaCommentRepository implements CommentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: CreateCommentData): Promise<CommentWithAuthor> {
    const comment = await this.prisma.comment.create({
      data: { userId: data.userId, postId: data.postId, content: data.content },
      include: commentInclude,
    });
    return toCommentWithAuthor(comment);
  }

  async findById(id: string): Promise<DomainCommentRecord | null> {
    const comment = await this.prisma.comment.findUnique({ where: { id } });
    return comment ? toCommentRecord(comment) : null;
  }

  async findByPost(
    postId: string,
    args: { limit: number; cursor?: Cursor | null },
  ): Promise<CommentWithAuthor[]> {
    const where: Prisma.CommentWhereInput = {
      postId,
      ...(args.cursor
        ? {
            OR: [
              { createdAt: { gt: args.cursor.createdAt } },
              {
                AND: [
                  { createdAt: args.cursor.createdAt },
                  { id: { gt: args.cursor.id } },
                ],
              },
            ],
          }
        : {}),
    };
    const comments = await this.prisma.comment.findMany({
      where,
      include: commentInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: args.limit,
    });
    return comments.map(toCommentWithAuthor);
  }

  async delete(id: string): Promise<void> {
    await this.prisma.comment.delete({ where: { id } });
  }

  async countByPost(postId: string): Promise<number> {
    return this.prisma.comment.count({ where: { postId } });
  }
}
