import type { AuthUser } from './domain';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      validatedBody?: unknown;
      validatedQuery?: unknown;
      validatedParams?: unknown;
    }
  }
}

export {};
