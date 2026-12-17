import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { AppConfig } from '../../config/env';
import { createRequireAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import type { UserRepository } from '../../types/domain';
import { ForbiddenError } from '../../utils/errors';
import type { TrendsController } from './trends.controller';
import {
  approveTrendBodySchema,
  listCandidatesQuerySchema,
  listTopicsQuerySchema,
  trendIdParamsSchema,
} from './trends.schema';

/** Admin gate: authenticated user whose email is in ADMIN_EMAILS. */
export function createRequireAdmin(config: AppConfig, users: UserRepository): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        next(new ForbiddenError('Admin access required'));
        return;
      }
      const user = await users.findById(req.user.id);
      if (!user || !config.adminEmails.includes(user.email.toLowerCase())) {
        next(new ForbiddenError('Admin access required'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Public discovery topics — names/metadata only, no unapproved assets. */
export function createPublicTrendsRouter(controller: TrendsController): Router {
  const router = Router();
  router.get('/', validate({ query: listTopicsQuerySchema }), controller.listTopics);
  return router;
}

/** Admin review + discovery endpoints. */
export function createAdminTrendsRouter(
  controller: TrendsController,
  config: AppConfig,
  users: UserRepository,
): Router {
  const router = Router();
  const guard = [createRequireAuth(config), createRequireAdmin(config, users)];

  router.get('/', ...guard, validate({ query: listCandidatesQuerySchema }), controller.listCandidates);
  router.post('/discover', ...guard, controller.discover);
  router.get(
    '/:trendId',
    ...guard,
    validate({ params: trendIdParamsSchema }),
    controller.getCandidate,
  );
  router.post(
    '/:trendId/approve',
    ...guard,
    validate({ params: trendIdParamsSchema, body: approveTrendBodySchema }),
    controller.approve,
  );
  router.post(
    '/:trendId/reject',
    ...guard,
    validate({ params: trendIdParamsSchema }),
    controller.reject,
  );
  return router;
}
