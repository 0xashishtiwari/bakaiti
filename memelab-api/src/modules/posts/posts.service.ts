import type { Logger } from 'pino';
import type {
  CloudinaryService,
} from '../../services/cloudinary.service';
import type {
  Cursor,
  LikeRepository,
  PostRepository,
  PostType,
  PostWithAuthor,
  PublicUser,
} from '../../types/domain';
import { ForbiddenError, NotFoundError, ValidationError } from '../../utils/errors';
import { validateAndProcessImage } from '../../utils/image';
import { encodeCursor } from '../../utils/pagination';
import type { CreatePostInput, UpdatePostInput } from './posts.schema';

export interface PostResponse {
  id: string;
  type: PostType;
  content: string;
  imageUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  author: PublicUser;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
}

export function toPostResponse(post: PostWithAuthor, likedByMe: boolean): PostResponse {
  return {
    id: post.id,
    type: post.type,
    content: post.content,
    imageUrl: post.imageUrl,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    author: post.author,
    likeCount: post.likeCount,
    commentCount: post.commentCount,
    likedByMe,
  };
}

export interface PostListResult {
  posts: PostResponse[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

type UploadedFile = Pick<Express.Multer.File, 'buffer'>;

export class PostsService {
  constructor(
    private readonly posts: PostRepository,
    private readonly likes: LikeRepository,
    private readonly cloudinary: CloudinaryService,
    private readonly logger: Logger,
  ) {}

  async createPost(
    userId: string,
    input: CreatePostInput,
    file?: UploadedFile,
  ): Promise<PostResponse> {
    const content = (input.content ?? '').trim();

    if (input.type === 'TEXT') {
      if (file) {
        throw new ValidationError('Text posts cannot include an image. Use type MEME instead.', [
          { field: 'image', message: 'Text posts cannot include an image' },
        ]);
      }
      if (!content) {
        throw new ValidationError('Text posts require content', [
          { field: 'content', message: 'Text posts require content' },
        ]);
      }
    } else if (!file) {
      throw new ValidationError('Meme posts require an image', [
        { field: 'image', message: 'Meme posts require an image' },
      ]);
    }

    const uploaded = file ? await this.uploadImage(file.buffer) : null;

    let createdId: string;
    try {
      const created = await this.posts.create({
        userId,
        type: input.type,
        content,
        imageUrl: uploaded?.url ?? null,
        imagePublicId: uploaded?.publicId ?? null,
      });
      createdId = created.id;
    } catch (err) {
      await this.deleteQuietly(uploaded?.publicId);
      throw err;
    }

    const withAuthor = await this.posts.findByIdWithAuthor(createdId);
    if (!withAuthor) throw new NotFoundError('Post not found');
    return toPostResponse(withAuthor, false);
  }

  async listPosts(
    args: { limit: number; cursor?: Cursor | null },
    currentUserId?: string,
  ): Promise<PostListResult> {
    const rows = await this.posts.findFeed({
      limit: args.limit + 1,
      cursor: args.cursor ?? null,
    });
    return this.paginate(rows, args.limit, currentUserId);
  }

  async getPost(postId: string, currentUserId?: string): Promise<PostResponse> {
    const post = await this.posts.findByIdWithAuthor(postId);
    if (!post) throw new NotFoundError('Post not found');
    const likedByMe = currentUserId
      ? await this.likes.exists(currentUserId, postId)
      : false;
    return toPostResponse(post, likedByMe);
  }

  async updatePost(
    userId: string,
    postId: string,
    input: UpdatePostInput,
    file?: UploadedFile,
  ): Promise<PostResponse> {
    const existing = await this.posts.findById(postId);
    if (!existing) throw new NotFoundError('Post not found');
    if (existing.userId !== userId) {
      throw new ForbiddenError('You can only edit your own posts');
    }

    const nextType = input.type ?? existing.type;
    const nextContent =
      input.content !== undefined ? input.content.trim() : existing.content;

    if (file && nextType === 'TEXT' && !input.type) {
      throw new ValidationError('Text posts cannot include an image. Use type MEME instead.', [
        { field: 'image', message: 'Text posts cannot include an image' },
      ]);
    }

    const uploaded = file ? await this.uploadImage(file.buffer) : null;

    const nextImageUrl = uploaded
      ? uploaded.url
      : input.removeImage
        ? null
        : existing.imageUrl;
    const nextImagePublicId = uploaded
      ? uploaded.publicId
      : input.removeImage
        ? null
        : existing.imagePublicId;

    if (nextType === 'MEME' && !nextImageUrl) {
      await this.deleteQuietly(uploaded?.publicId);
      throw new ValidationError('Meme posts require an image', [
        { field: 'image', message: 'Meme posts require an image' },
      ]);
    }
    if (nextType === 'TEXT' && !nextContent) {
      await this.deleteQuietly(uploaded?.publicId);
      throw new ValidationError('Text posts require content', [
        { field: 'content', message: 'Text posts require content' },
      ]);
    }

    try {
      await this.posts.update(postId, {
        type: nextType,
        content: nextContent,
        imageUrl: nextImageUrl,
        imagePublicId: nextImagePublicId,
      });
    } catch (err) {
      await this.deleteQuietly(uploaded?.publicId);
      throw err;
    }

    // Only delete the replaced asset after the DB update succeeded.
    const replacedPublicId = existing.imagePublicId;
    if (
      replacedPublicId &&
      (uploaded || input.removeImage) &&
      replacedPublicId !== nextImagePublicId
    ) {
      await this.deleteQuietly(replacedPublicId);
    }

    const withAuthor = await this.posts.findByIdWithAuthor(postId);
    if (!withAuthor) throw new NotFoundError('Post not found');
    const likedByMe = await this.likes.exists(userId, postId);
    return toPostResponse(withAuthor, likedByMe);
  }

  async deletePost(userId: string, postId: string): Promise<void> {
    const existing = await this.posts.findById(postId);
    if (!existing) throw new NotFoundError('Post not found');
    if (existing.userId !== userId) {
      throw new ForbiddenError('You can only delete your own posts');
    }
    await this.posts.delete(postId);
    // DB row is gone (likes/comments cascade); clean the asset best-effort.
    await this.deleteQuietly(existing.imagePublicId);
  }

  private async paginate(
    rows: PostWithAuthor[],
    limit: number,
    currentUserId?: string,
  ): Promise<PostListResult> {
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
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
      limit,
    };
  }

  private async uploadImage(buffer: Buffer) {
    const processed = await validateAndProcessImage(buffer);
    return this.cloudinary.upload(processed.buffer);
  }

  private async deleteQuietly(publicId: string | null | undefined): Promise<void> {
    if (!publicId) return;
    try {
      await this.cloudinary.delete(publicId);
    } catch (err) {
      this.logger.warn({ err, publicId }, 'Failed to delete Cloudinary asset');
    }
  }
}
