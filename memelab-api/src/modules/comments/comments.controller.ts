import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { body, params, query } from '../../middlewares/validate';
import { decodeCursor } from '../../utils/pagination';
import { sendSuccess } from '../../utils/response';
import type { CursorInput } from '../posts/posts.schema';
import type { CreateCommentInput } from './comments.schema';
import type { CommentsService } from './comments.service';

export class CommentsController {
  constructor(private readonly service: CommentsService) {}

  listByPost: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { postId } = params<{ postId: string }>(req);
      const { limit, cursor } = query<CursorInput>(req);
      const result = await this.service.listComments(postId, {
        limit,
        cursor: cursor ? decodeCursor(cursor) : null,
      });
      return sendSuccess(res, 200, 'Comments retrieved successfully', result);
    } catch (err) {
      return next(err);
    }
  };

  create: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { postId } = params<{ postId: string }>(req);
      const comment = await this.service.createComment(
        req.user?.id as string,
        postId,
        body<CreateCommentInput>(req),
      );
      return sendSuccess(res, 201, 'Comment created successfully', { comment });
    } catch (err) {
      return next(err);
    }
  };

  remove: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { commentId } = params<{ commentId: string }>(req);
      await this.service.deleteComment(req.user?.id as string, commentId);
      return sendSuccess(res, 200, 'Comment deleted successfully', { id: commentId });
    } catch (err) {
      return next(err);
    }
  };
}
