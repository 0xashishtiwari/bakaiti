import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createOptionalAuth, createRequireAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import { cursorPaginationQuerySchema } from '../posts/posts.schema';
import type { UsersController } from './users.controller';
import { updateMeSchema, usernameParamsSchema } from './users.schema';

/**
 * @openapi
 * /api/v1/users/{username}:
 *   get:
 *     tags: [Users]
 *     summary: Get a public profile by username
 *     parameters:
 *       - in: path
 *         name: username
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Public profile }
 *       404: { description: User not found }
 * /api/v1/users/me:
 *   patch:
 *     tags: [Users]
 *     summary: Update the authenticated user's profile
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               username: { type: string }
 *               displayName: { type: string }
 *               bio: { type: string, nullable: true }
 *               avatarUrl: { type: string, format: uri, nullable: true }
 *     responses:
 *       200: { description: Updated profile }
 *       401: { description: Unauthorized }
 *       409: { description: Username already taken }
 * /api/v1/users/{username}/posts:
 *   get:
 *     tags: [Users]
 *     summary: List a user's posts (cursor pagination)
 *     parameters:
 *       - in: path
 *         name: username
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *       - in: query
 *         name: cursor
 *         schema: { type: string }
 *     responses:
 *       200: { description: User posts }
 *       404: { description: User not found }
 */
export function createUsersRouter(controller: UsersController, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);
  const optionalAuth = createOptionalAuth(config);

  router.patch('/me', requireAuth, validate({ body: updateMeSchema }), controller.updateMe);
  router.get(
    '/:username',
    validate({ params: usernameParamsSchema }),
    controller.getByUsername,
  );
  router.get(
    '/:username/posts',
    optionalAuth,
    validate({ params: usernameParamsSchema, query: cursorPaginationQuerySchema }),
    controller.listUserPosts,
  );

  return router;
}
