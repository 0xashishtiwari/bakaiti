import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AppConfig } from '../config/env';
import { sendError } from '../utils/response';

/** Global limiter applied to the whole API. */
export function createGlobalRateLimiter(config: AppConfig): RequestHandler {
  return rateLimit({
    windowMs: config.rateLimits.windowMs,
    limit: config.rateLimits.globalMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      sendError(res, 429, 'Too many requests. Please try again later.');
      void req;
    },
  });
}

/** Stricter limiter for credential endpoints (register/login). */
export function createAuthRateLimiter(config: AppConfig): RequestHandler {
  return rateLimit({
    windowMs: config.rateLimits.windowMs,
    limit: config.rateLimits.authMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      sendError(res, 429, 'Too many authentication attempts. Please try again later.');
      void req;
    },
  });
}
