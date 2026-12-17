import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { params, query } from '../../middlewares/validate';
import { sendSuccess } from '../../utils/response';
import type { ListTemplatesInput } from './templates.schema';
import type { TemplatesService } from './templates.service';

export class TemplatesController {
  constructor(private readonly service: TemplatesService) {}

  list: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.list(query<ListTemplatesInput>(req));
      return sendSuccess(res, 200, 'Templates retrieved successfully', result);
    } catch (err) {
      return next(err);
    }
  };

  getById: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { templateId } = params<{ templateId: string }>(req);
      const template = await this.service.getById(templateId);
      return sendSuccess(res, 200, 'Template retrieved successfully', { template });
    } catch (err) {
      return next(err);
    }
  };

  listCategories: RequestHandler = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const categories = await this.service.listCategories();
      return sendSuccess(res, 200, 'Template categories retrieved successfully', { categories });
    } catch (err) {
      return next(err);
    }
  };
}
