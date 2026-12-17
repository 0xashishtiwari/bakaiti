import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { body, params, query } from '../../middlewares/validate';
import { decodeCursor } from '../../utils/pagination';
import { sendSuccess } from '../../utils/response';
import type { CreatePostInput, CursorInput, UpdatePostInput } from './posts.schema';
import type { PostsService } from './posts.service';

export class PostsController {
  constructor(private readonly service: PostsService) {}

  list: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { limit, cursor } = query<CursorInput>(req);
      const result = await this.service.listPosts(
        { limit, cursor: cursor ? decodeCursor(cursor) : null },
        req.user?.id,
      );
      return sendSuccess(res, 200, 'Posts retrieved successfully', result);
    } catch (err) {
      return next(err);
    }
  };

  getById: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { postId } = params<{ postId: string }>(req);
      const post = await this.service.getPost(postId, req.user?.id);
      return sendSuccess(res, 200, 'Post retrieved successfully', { post });
    } catch (err) {
      return next(err);
    }
  };

  create: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id as string;
      const post = await this.service.createPost(userId, body<CreatePostInput>(req), req.file);
      return sendSuccess(res, 201, 'Post created successfully', { post });
    } catch (err) {
      return next(err);
    }
  };

  update: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id as string;
      const { postId } = params<{ postId: string }>(req);
      const post = await this.service.updatePost(
        userId,
        postId,
        body<UpdatePostInput>(req),
        req.file,
      );
      return sendSuccess(res, 200, 'Post updated successfully', { post });
    } catch (err) {
      return next(err);
    }
  };

  remove: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id as string;
      const { postId } = params<{ postId: string }>(req);
      await this.service.deletePost(userId, postId);
      return sendSuccess(res, 200, 'Post deleted successfully', { id: postId });
    } catch (err) {
      return next(err);
    }
  };
}
