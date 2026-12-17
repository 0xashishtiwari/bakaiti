import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { AppError, UniqueConstraintError } from '../utils/errors';
import { sendError } from '../utils/response';

export function createErrorHandler(logger: Logger) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (err: unknown, req: Request, res: Response, _next: NextFunction): Response => {
    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error({ err }, 'Request failed');
      }
      return sendError(res, err.statusCode, err.message, err.errors);
    }

    if (err instanceof UniqueConstraintError) {
      return sendError(res, 409, err.message);
    }

    if (err instanceof ZodError) {
      return sendError(
        res,
        400,
        'Validation failed',
        err.issues.map((issue) => ({ field: issue.path.join('.') || 'request', message: issue.message })),
      );
    }

    if (err instanceof MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return sendError(res, 413, 'Uploaded file is too large', [
          { field: 'image', message: 'Uploaded file is too large' },
        ]);
      }
      return sendError(res, 400, 'File upload failed', [
        { field: 'image', message: err.message },
      ]);
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        return sendError(res, 409, 'A record with the same unique value already exists');
      }
      if (err.code === 'P2025') {
        return sendError(res, 404, 'Record not found');
      }
      if (err.code === 'P2003') {
        return sendError(res, 400, 'Related record does not exist');
      }
    }

    // CORS rejection: err.message comes from our allow-list check.
    if (err instanceof Error && err.message.includes('is not allowed by CORS')) {
      return sendError(res, 403, 'Origin is not allowed');
    }

    // Malformed JSON body.
    if (err instanceof SyntaxError && 'body' in err) {
      return sendError(res, 400, 'Invalid JSON body');
    }

    logger.error({ err, path: req.originalUrl }, 'Unhandled error');
    return sendError(res, 500, 'Internal server error');
  };
}
