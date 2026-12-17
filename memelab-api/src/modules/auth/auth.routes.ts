import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createRequireAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import type { AuthController } from './auth.controller';
import { loginSchema, registerSchema } from './auth.schema';
import type { RequestHandler } from 'express';

/**
 * @openapi
 * /api/v1/auth/register:
 *   post:
 *     tags: [Auth]
 *     summary: Register a new account (sets httpOnly auth cookie)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, email, password]
 *             properties:
 *               username: { type: string, example: meme_fan }
 *               email: { type: string, format: email, example: fan@example.com }
 *               password: { type: string, format: password, example: "Str0ng!pass" }
 *               displayName: { type: string, example: Meme Fan }
 *     responses:
 *       201: { description: Registered }
 *       400: { description: Validation failed }
 *       409: { description: Email or username already exists }
 * /api/v1/auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Log in (sets httpOnly auth cookie)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string, format: email }
 *               password: { type: string, format: password }
 *     responses:
 *       200: { description: Logged in }
 *       401: { description: Invalid email or password }
 * /api/v1/auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Log out (clears auth cookie)
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200: { description: Logged out }
 *       401: { description: Unauthorized }
 * /api/v1/auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: Get the authenticated user
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200: { description: Current user }
 *       401: { description: Unauthorized }
 */
export function createAuthRouter(
  controller: AuthController,
  config: AppConfig,
  authRateLimiter: RequestHandler,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);

  router.post('/register', authRateLimiter, validate({ body: registerSchema }), controller.register);
  router.post('/login', authRateLimiter, validate({ body: loginSchema }), controller.login);
  router.post('/logout', requireAuth, controller.logout);
  router.get('/me', requireAuth, controller.me);

  return router;
}
