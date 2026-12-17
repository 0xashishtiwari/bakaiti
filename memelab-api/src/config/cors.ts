import type { CorsOptions } from 'cors';
import type { AppConfig } from './env';

/**
 * Credentialed CORS restricted to an explicit allow-list of frontend
 * origins. Requests without an Origin header (curl, tests, mobile
 * clients) are allowed so the API stays usable outside a browser.
 */
export function createCorsOptions(config: AppConfig): CorsOptions {
  return {
    origin: (origin, callback) => {
      if (!origin || config.frontendOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`Origin ${origin} is not allowed by CORS`));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-CSRF-Token'],
  };
}
