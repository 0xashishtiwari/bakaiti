import pino from 'pino';
import type { AppConfig } from '../config/env';

export function createLogger(config: AppConfig): pino.Logger {
  return pino({
    level: config.logLevel,
    base: { service: 'memelab-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.passwordHash'],
  });
}
