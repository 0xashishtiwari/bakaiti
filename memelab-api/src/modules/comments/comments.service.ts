import type {
  CommentRepository,
  CommentWithAuthor,
  Cursor,
  PostRepository,
  PublicUser,
} from '../../types/domain';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { encodeCursor } from '../../utils/pagination';
import type { CreateCommentInput } from './comments.schema';

export interface CommentResponse {
  id: string;
  postId: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
  author: PublicUser;
}

export function toCommentResponse(comment: CommentWithAuthor): CommentResponse {
  return {
    id: comment.id,
    postId: comment.postId,
    content: comment.content,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    author: comment.author,
  };
}

export interface CommentListResult {
  comments: CommentResponse[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export class CommentsService {
  constructor(
    private readonly comments: CommentRepository,
    private readonly posts: PostRepository,
  ) {}

  async listComments(
    postId: string,
    args: { limit: number; cursor?: Cursor | null },
  ): Promise<CommentListResult> {
    await this.assertPostExists(postId);
    const rows = await this.comments.findByPost(postId, {
      limit: args.limit + 1,
      cursor: args.cursor ?? null,
    });
    const hasMore = rows.length > args.limit;
    const page = hasMore ? rows.slice(0, args.limit) : rows;
    const last = page[page.length - 1];
    return {
      comments: page.map(toCommentResponse),
      nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
      hasMore,
      limit: args.limit,
    };
  }

  async createComment(
    userId: string,
    postId: string,
    input: CreateCommentInput,
  ): Promise<CommentResponse> {
    await this.assertPostExists(postId);
    const comment = await this.comments.create({
      userId,
      postId,
      content: input.content,
    });
    return toCommentResponse(comment);
  }

  async deleteComment(userId: string, commentId: string): Promise<void> {
    const comment = await this.comments.findById(commentId);
    if (!comment) throw new NotFoundError('Comment not found');
    if (comment.userId !== userId) {
      throw new ForbiddenError('You can only delete your own comments');
    }
    await this.comments.delete(commentId);
  }

  private async assertPostExists(postId: string): Promise<void> {
    const post = await this.posts.findById(postId);
    if (!post) throw new NotFoundError('Post not found');
  }
}
