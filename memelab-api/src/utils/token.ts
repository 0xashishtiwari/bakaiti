import jwt, { type SignOptions } from 'jsonwebtoken';
import type { AppConfig } from '../config/env';
import type { AuthUser } from '../types/domain';
import { UnauthorizedError } from './errors';

interface TokenPayload {
  sub: string;
  username: string;
}

export function signToken(user: AuthUser, config: AppConfig): string {
  const payload: TokenPayload = { sub: user.id, username: user.username };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string, config: AppConfig): AuthUser {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === 'string' || !decoded.sub) {
      throw new UnauthorizedError('Invalid authentication token');
    }
    return { id: String(decoded.sub), username: String(decoded.username ?? '') };
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    throw new UnauthorizedError('Invalid or expired authentication token');
  }
}

/** Convert a jsonwebtoken-style duration (e.g. "7d", "24h") to milliseconds. */
export function expiryToMs(expiresIn: string): number {
  const match = /^(\d+)\s*(ms|s|m|h|d|w|y)?$/.exec(expiresIn.trim());
  if (!match) {
    //jsonwebtoken also accepts plain seconds; fall back to 7 days.
    const seconds = Number(expiresIn);
    return Number.isFinite(seconds) ? seconds * 1000 : 7 * 24 * 60 * 60 * 1000;
  }
  const value = Number(match[1]);
  const unit = match[2] ?? 's';
  const multipliers: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
    y: 365 * 24 * 60 * 60 * 1000,
  };
  return value * (multipliers[unit] ?? 1000);
}
