import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { query } from '../../middlewares/validate';
import { sendSuccess } from '../../utils/response';
import type { TrendingInput } from './trending.schema';
import type { TrendingService } from './trending.service';

export class TrendingController {
  constructor(private readonly service: TrendingService) {}

  getTrending: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.getTrending(query<TrendingInput>(req), req.user?.id);
      return sendSuccess(res, 200, 'Trending posts retrieved successfully', result);
    } catch (err) {
      return next(err);
    }
  };
}
