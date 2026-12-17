import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../config/env';
import { ForbiddenError } from '../utils/errors';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence for cookie-authenticated, cross-origin deployments.
 *
 * The auth cookie is SameSite=None; Secure in production so the
 * frontend on another Render domain can send it. Browsers always
 * attach an Origin header to cross-origin mutating requests, so we
 * reject any mutating request whose Origin (or Referer fallback) is
 * not on the explicit frontend allow-list. Non-browser clients that
 * send no Origin are unaffected.
 */
export function createCsrfProtection(config: AppConfig): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!MUTATING_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin') ?? refererOrigin(req.get('referer'));
    if (origin && !config.frontendOrigins.includes(origin)) {
      next(new ForbiddenError('CSRF validation failed: origin is not allowed'));
      return;
    }
    next();
  };
}

function refererOrigin(referer: string | undefined): string | undefined {
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}
