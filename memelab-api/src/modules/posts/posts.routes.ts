import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createOptionalAuth, createRequireAuth } from '../../middlewares/authenticate';
import { createImageUpload } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import type { PostsController } from './posts.controller';
import {
  createPostSchema,
  cursorPaginationQuerySchema,
  postIdParamsSchema,
  updatePostSchema,
} from './posts.schema';

/**
 * @openapi
 * /api/v1/posts:
 *   get:
 *     tags: [Posts]
 *     summary: Public feed (cursor pagination)
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20, maximum: 50 }
 *       - in: query
 *         name: cursor
 *         schema: { type: string }
 *     responses:
 *       200: { description: Feed page with nextCursor }
 *   post:
 *     tags: [Posts]
 *     summary: Create a post (multipart; MEME requires image file)
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [type]
 *             properties:
 *               type: { type: string, enum: [MEME, TEXT] }
 *               content: { type: string }
 *               image: { type: string, format: binary }
 *     responses:
 *       201: { description: Post created }
 *       400: { description: Validation failed }
 *       401: { description: Unauthorized }
 * /api/v1/posts/{postId}:
 *   get:
 *     tags: [Posts]
 *     summary: Get a single post
 *     parameters:
 *       - in: path
 *         name: postId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Post }
 *       404: { description: Post not found }
 */
export function createPostsRouter(
  controller: PostsController,
  config: AppConfig,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);
  const optionalAuth = createOptionalAuth(config);
  const upload = createImageUpload(config);

  router.get(
    '/',
    optionalAuth,
    validate({ query: cursorPaginationQuerySchema }),
    controller.list,
  );
  router.get(
    '/:postId',
    optionalAuth,
    validate({ params: postIdParamsSchema }),
    controller.getById,
  );
  router.post(
    '/',
    requireAuth,
    upload.single('image'),
    validate({ body: createPostSchema }),
    controller.create,
  );
  router.patch(
    '/:postId',
    requireAuth,
    upload.single('image'),
    validate({ params: postIdParamsSchema, body: updatePostSchema }),
    controller.update,
  );
  router.delete(
    '/:postId',
    requireAuth,
    validate({ params: postIdParamsSchema }),
    controller.remove,
  );

  return router;
}
