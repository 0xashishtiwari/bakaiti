import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createRequireAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import type { CommentsController } from './comments.controller';
import {
  commentIdParamsSchema,
  createCommentSchema,
  cursorPaginationQuerySchema,
  postIdParamsSchema,
} from './comments.schema';

/**
 * @openapi
 * /api/v1/posts/{postId}/comments:
 *   get:
 *     tags: [Comments]
 *     summary: List comments on a post (oldest first, cursor pagination)
 *     parameters:
 *       - in: path
 *         name: postId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *       - in: query
 *         name: cursor
 *         schema: { type: string }
 *     responses:
 *       200: { description: Comments }
 *       404: { description: Post not found }
 *   post:
 *     tags: [Comments]
 *     summary: Comment on a post
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: postId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [content]
 *             properties:
 *               content: { type: string, maxLength: 500 }
 *     responses:
 *       201: { description: Comment created }
 *       400: { description: Validation failed }
 *       401: { description: Unauthorized }
 *       404: { description: Post not found }
 * /api/v1/comments/{commentId}:
 *   delete:
 *     tags: [Comments]
 *     summary: Delete your own comment
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: commentId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Comment deleted }
 *       401: { description: Unauthorized }
 *       403: { description: Not your comment }
 *       404: { description: Comment not found }
 */
export function createCommentsRouter(controller: CommentsController, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);

  router.get(
    '/posts/:postId/comments',
    validate({ params: postIdParamsSchema, query: cursorPaginationQuerySchema }),
    controller.listByPost,
  );
  router.post(
    '/posts/:postId/comments',
    requireAuth,
    validate({ params: postIdParamsSchema, body: createCommentSchema }),
    controller.create,
  );
  router.delete(
    '/comments/:commentId',
    requireAuth,
    validate({ params: commentIdParamsSchema }),
    controller.remove,
  );

  return router;
}
