import type { Response } from 'express';
import type { AppConfig } from '../config/env';
import { expiryToMs } from './token';

export function setAuthCookie(res: Response, token: string, config: AppConfig): void {
  res.cookie(config.cookie.name, token, {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path: '/',
    maxAge: expiryToMs(config.jwtExpiresIn),
  });
}

export function clearAuthCookie(res: Response, config: AppConfig): void {
  res.cookie(config.cookie.name, '', {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path: '/',
    expires: new Date(0),
  });
}
