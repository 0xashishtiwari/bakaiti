import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { params } from '../../middlewares/validate';
import { sendSuccess } from '../../utils/response';
import type { LikesService } from './likes.service';

export class LikesController {
  constructor(private readonly service: LikesService) {}

  like: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { postId } = params<{ postId: string }>(req);
      const result = await this.service.like(req.user?.id as string, postId);
      return sendSuccess(res, 200, 'Post liked successfully', result);
    } catch (err) {
      return next(err);
    }
  };

  unlike: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { postId } = params<{ postId: string }>(req);
      const result = await this.service.unlike(req.user?.id as string, postId);
      return sendSuccess(res, 200, 'Post unliked successfully', result);
    } catch (err) {
      return next(err);
    }
  };
}
