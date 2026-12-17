import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../config/env';
import type { AuthUser } from '../types/domain';
import { UnauthorizedError } from '../utils/errors';
import { verifyToken } from '../utils/token';

function readToken(req: Request, config: AppConfig): string | undefined {
  const fromCookie = req.cookies?.[config.cookie.name] as string | undefined;
  if (fromCookie) return fromCookie;
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length);
  return undefined;
}

/** Require a valid session; populates req.user. */
export function createRequireAuth(config: AppConfig): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = readToken(req, config);
    if (!token) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    try {
      req.user = verifyToken(token, config);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Populate req.user when a valid token is present, otherwise continue
 * as a guest. Used on public endpoints (feed, post detail) so callers
 * can see personalised state such as "liked by me".
 */
export function createOptionalAuth(config: AppConfig): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = readToken(req, config);
    if (!token) {
      next();
      return;
    }
    try {
      const user: AuthUser = verifyToken(token, config);
      req.user = user;
    } catch {
      // Invalid/expired cookie on a public route: fall back to guest.
    }
    next();
  };
}
