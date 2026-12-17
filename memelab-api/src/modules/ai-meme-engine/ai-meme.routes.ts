import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createRequireAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import type { UserRepository } from '../../types/domain';
import { createRequireAdmin } from '../trends/trends.routes';
import type { AiMemeController } from './ai-meme.controller';
import {
  generatedIdParamsSchema,
  ideaIdParamsSchema,
  jobIdParamsSchema,
  listGeneratedQuerySchema,
  listIdeasQuerySchema,
  listJobsQuerySchema,
  noteGeneratedBodySchema,
  reviewGeneratedBodySchema,
} from './ai-meme.schema';

/** Admin-only AI meme engine endpoints (same gate as trend review). */
export function createAiMemeRouter(
  controller: AiMemeController,
  config: AppConfig,
  users: UserRepository,
): Router {
  const router = Router();
  const guard = [createRequireAuth(config), createRequireAdmin(config, users)];

  router.post('/run-discovery', ...guard, controller.runDiscovery);
  router.get('/jobs', ...guard, validate({ query: listJobsQuerySchema }), controller.listJobs);
  router.get('/jobs/:id', ...guard, validate({ params: jobIdParamsSchema }), controller.getJob);
  router.get('/status', ...guard, controller.getStatus);
  router.get('/ideas', ...guard, validate({ query: listIdeasQuerySchema }), controller.listIdeas);
  router.get('/ideas/:id', ...guard, validate({ params: ideaIdParamsSchema }), controller.getIdea);
  router.get('/generated', ...guard, validate({ query: listGeneratedQuerySchema }), controller.listGenerated);
  router.get('/generated/:id', ...guard, validate({ params: generatedIdParamsSchema }), controller.getGenerated);
  router.post('/generated/:id/approve', ...guard, validate({ params: generatedIdParamsSchema, body: reviewGeneratedBodySchema }), controller.approveGenerated);
  router.post('/generated/:id/reject', ...guard, validate({ params: generatedIdParamsSchema, body: reviewGeneratedBodySchema }), controller.rejectGenerated);
  router.post('/generated/:id/notes', ...guard, validate({ params: generatedIdParamsSchema, body: noteGeneratedBodySchema }), controller.addGeneratedNote);
  router.post('/generated/:id/publish', ...guard, validate({ params: generatedIdParamsSchema }), controller.publishGenerated);
  router.post('/performance/collect', ...guard, controller.collectPerformance);
  router.get('/performance', ...guard, controller.getPerformanceDashboard);
  router.get('/generated/:id/performance', ...guard, validate({ params: generatedIdParamsSchema }), controller.getGeneratedPerformance);
  return router;
}
