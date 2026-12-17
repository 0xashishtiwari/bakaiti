import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { body, params, query } from '../../middlewares/validate';
import { decodeCursor } from '../../utils/pagination';
import { sendSuccess } from '../../utils/response';
import type { CursorInput } from '../posts/posts.schema';
import type { UpdateMeInput } from './users.schema';
import type { UsersService } from './users.service';

export class UsersController {
  constructor(private readonly service: UsersService) {}

  getByUsername: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { username } = params<{ username: string }>(req);
      const user = await this.service.getByUsername(username);
      return sendSuccess(res, 200, 'User retrieved successfully', { user });
    } catch (err) {
      return next(err);
    }
  };

  updateMe: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id as string;
      const user = await this.service.updateMe(userId, body<UpdateMeInput>(req));
      return sendSuccess(res, 200, 'Profile updated successfully', { user });
    } catch (err) {
      return next(err);
    }
  };

  listUserPosts: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { username } = params<{ username: string }>(req);
      const { limit, cursor } = query<CursorInput>(req);
      const result = await this.service.listUserPosts(
        username,
        { limit, cursor: cursor ? decodeCursor(cursor) : null },
        req.user?.id,
      );
      return sendSuccess(res, 200, 'User posts retrieved successfully', result);
    } catch (err) {
      return next(err);
    }
  };
}
