import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodObject, ZodRawShape } from 'zod';
import { ZodError } from 'zod';
import { ValidationError, type ApiFieldError } from '../utils/errors';

interface ValidationSchemas {
  body?: ZodObject<ZodRawShape>;
  query?: ZodObject<ZodRawShape>;
  params?: ZodObject<ZodRawShape>;
}

/**
 * Validate (and coerce) body/query/params with Zod and store the parsed
 * values on the request. Controllers must read from req.validated* so
 * they only ever see validated input.
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schemas.params) {
        req.validatedParams = schemas.params.parse(req.params);
      }
      if (schemas.query) {
        req.validatedQuery = schemas.query.parse(req.query);
      }
      if (schemas.body) {
        req.validatedBody = schemas.body.parse(req.body ?? {});
      }
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const errors: ApiFieldError[] = err.issues.map((issue) => ({
          field: issue.path.join('.') || 'request',
          message: issue.message,
        }));
        next(new ValidationError('Validation failed', errors));
        return;
      }
      next(err);
    }
  };
}

export function body<T>(req: Request): T {
  return req.validatedBody as T;
}

export function query<T>(req: Request): T {
  return req.validatedQuery as T;
}

export function params<T>(req: Request): T {
  return req.validatedParams as T;
}
