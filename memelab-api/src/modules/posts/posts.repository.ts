import type { Prisma, PrismaClient, Post } from '@prisma/client';
import type {
  CreatePostData,
  Cursor,
  PostRecord,
  PostWithAuthor,
  PostRepository,
  UpdatePostData,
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

const postWithAuthorInclude = {
  author: { select: authorSelect },
  _count: { select: { likes: true, comments: true } },
} satisfies Prisma.PostInclude;

type PostWithAuthorRow = Prisma.PostGetPayload<{ include: typeof postWithAuthorInclude }>;

function toPostRecord(post: Post): PostRecord {
  return {
    id: post.id,
    userId: post.userId,
    type: post.type,
    content: post.content,
    imageUrl: post.imageUrl,
    imagePublicId: post.imagePublicId,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

function toPostWithAuthor(row: PostWithAuthorRow): PostWithAuthor {
  return {
    ...toPostRecord(row),
    author: {
      id: row.author.id,
      username: row.author.username,
      displayName: row.author.displayName,
      avatarUrl: row.author.avatarUrl,
      bio: row.author.bio,
      createdAt: row.author.createdAt,
      updatedAt: row.author.updatedAt,
    },
    likeCount: row._count.likes,
    commentCount: row._count.comments,
  };
}

export class PrismaPostRepository implements PostRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: CreatePostData): Promise<PostRecord> {
    const post = await this.prisma.post.create({
      data: {
        userId: data.userId,
        type: data.type,
        content: data.content,
        imageUrl: data.imageUrl,
        imagePublicId: data.imagePublicId,
      },
    });
    return toPostRecord(post);
  }

  async findById(id: string): Promise<PostRecord | null> {
    const post = await this.prisma.post.findUnique({ where: { id } });
    return post ? toPostRecord(post) : null;
  }

  async findByIdWithAuthor(id: string): Promise<PostWithAuthor | null> {
    const post = await this.prisma.post.findUnique({
      where: { id },
      include: postWithAuthorInclude,
    });
    return post ? toPostWithAuthor(post) : null;
  }

  async findFeed(args: {
    limit: number;
    cursor?: Cursor | null;
    authorId?: string;
  }): Promise<PostWithAuthor[]> {
    const where: Prisma.PostWhereInput = {
      ...(args.authorId ? { userId: args.authorId } : {}),
      ...(args.cursor
        ? {
            OR: [
              { createdAt: { lt: args.cursor.createdAt } },
              {
                AND: [
                  { createdAt: args.cursor.createdAt },
                  { id: { lt: args.cursor.id } },
                ],
              },
            ],
          }
        : {}),
    };
    const posts = await this.prisma.post.findMany({
      where,
      include: postWithAuthorInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: args.limit,
    });
    return posts.map(toPostWithAuthor);
  }

  async findRecentWithEngagement(since: Date): Promise<PostWithAuthor[]> {
    const posts = await this.prisma.post.findMany({
      where: { createdAt: { gte: since } },
      include: postWithAuthorInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 500,
    });
    return posts.map(toPostWithAuthor);
  }

  async update(id: string, data: UpdatePostData): Promise<PostRecord> {
    const post = await this.prisma.post.update({
      where: { id },
      data: {
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.content !== undefined ? { content: data.content } : {}),
        ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
        ...(data.imagePublicId !== undefined ? { imagePublicId: data.imagePublicId } : {}),
      },
    });
    return toPostRecord(post);
  }

  async delete(id: string): Promise<void> {
    await this.prisma.post.delete({ where: { id } });
  }
}
