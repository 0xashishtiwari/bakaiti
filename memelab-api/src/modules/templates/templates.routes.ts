import { Router } from 'express';
import { validate } from '../../middlewares/validate';
import type { TemplatesController } from './templates.controller';
import { listTemplatesQuerySchema, templateIdParamsSchema } from './templates.schema';

/**
 * @openapi
 * /api/v1/templates:
 *   get:
 *     tags: [Templates]
 *     summary: List active templates (search, category filter, pagination)
 *     parameters:
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: category
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20, maximum: 50 }
 *     responses:
 *       200: { description: Templates }
 * /api/v1/templates/categories:
 *   get:
 *     tags: [Templates]
 *     summary: List distinct active template categories
 *     responses:
 *       200: { description: Categories }
 * /api/v1/templates/{templateId}:
 *   get:
 *     tags: [Templates]
 *     summary: Get a template by id
 *     parameters:
 *       - in: path
 *         name: templateId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Template }
 *       404: { description: Template not found }
 */
export function createTemplatesRouter(controller: TemplatesController): Router {
  const router = Router();

  router.get('/', validate({ query: listTemplatesQuerySchema }), controller.list);
  // Must be registered before /:templateId.
  router.get('/categories', controller.listCategories);
  router.get(
    '/:templateId',
    validate({ params: templateIdParamsSchema }),
    controller.getById,
  );

  return router;
}
