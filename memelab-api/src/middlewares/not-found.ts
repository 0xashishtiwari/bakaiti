import type { NextFunction, Request, Response } from 'express';
import { sendError } from '../utils/response';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function notFoundHandler(req: Request, res: Response, _next: NextFunction): Response {
  return sendError(res, 404, 'Route not found');
}
