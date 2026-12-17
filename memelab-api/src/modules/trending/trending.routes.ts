import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createOptionalAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import type { TrendingController } from './trending.controller';
import { trendingQuerySchema } from './trending.schema';

/**
 * @openapi
 * /api/v1/trending:
 *   get:
 *     tags: [Trending]
 *     summary: Ranked trending posts within MemeLab (time-decayed engagement)
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20, maximum: 50 }
 *     responses:
 *       200: { description: Ranked posts with score, likeCount, commentCount }
 */
export function createTrendingRouter(controller: TrendingController, config: AppConfig): Router {
  const router = Router();
  router.get(
    '/',
    createOptionalAuth(config),
    validate({ query: trendingQuerySchema }),
    controller.getTrending,
  );
  return router;
}
