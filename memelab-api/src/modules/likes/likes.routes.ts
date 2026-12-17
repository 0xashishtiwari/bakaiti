import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createRequireAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import type { LikesController } from './likes.controller';
import { postIdParamsSchema } from './likes.schema';

/**
 * @openapi
 * /api/v1/posts/{postId}/like:
 *   post:
 *     tags: [Likes]
 *     summary: Like a post (idempotent)
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: postId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Liked, with updated likeCount }
 *       401: { description: Unauthorized }
 *       404: { description: Post not found }
 *   delete:
 *     tags: [Likes]
 *     summary: Unlike a post (idempotent)
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: postId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Unliked, with updated likeCount }
 *       401: { description: Unauthorized }
 *       404: { description: Post not found }
 */
export function createLikesRouter(controller: LikesController, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);

  router.post(
    '/:postId/like',
    requireAuth,
    validate({ params: postIdParamsSchema }),
    controller.like,
  );
  router.delete(
    '/:postId/like',
    requireAuth,
    validate({ params: postIdParamsSchema }),
    controller.unlike,
  );

  return router;
}
