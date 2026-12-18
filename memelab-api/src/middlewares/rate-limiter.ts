import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AppConfig } from '../config/env';
import { sendError } from '../utils/response';

/**
 * Rate-limit key. In production the API sits behind Cloudflare (Render)
 * and, for browser traffic, the Vercel rewrite proxy — req.ip is then a
 * shared edge address and every user would share one budget. Prefer the
 * edge-asserted client IP headers (x-real-ip from Vercel, cf-connecting-ip
 * from Cloudflare) and fall back to req.ip for direct/local traffic.
 */
function clientKey(req: Request): string {
  return req.get('x-real-ip') ?? req.get('cf-connecting-ip') ?? req.ip ?? 'unknown';
}

/** Global limiter applied to the whole API. */
export function createGlobalRateLimiter(config: AppConfig): RequestHandler {
  return rateLimit({
    windowMs: config.rateLimits.windowMs,
    limit: config.rateLimits.globalMax,
    keyGenerator: clientKey,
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
    keyGenerator: clientKey,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      sendError(res, 429, 'Too many authentication attempts. Please try again later.');
      void req;
    },
  });
}
