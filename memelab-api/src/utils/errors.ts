export interface ApiFieldError {
  field: string;
  message: string;
}

/** Operational error carrying a safe, client-facing message. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly errors?: ApiFieldError[];

  constructor(statusCode: number, message: string, errors?: ApiFieldError[]) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    if (errors !== undefined) {
      this.errors = errors;
    }
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', errors?: ApiFieldError[]) {
    super(400, message, errors);
    this.name = 'ValidationError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(401, message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super(403, message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super(404, message);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict') {
    super(409, message);
    this.name = 'ConflictError';
  }
}

/** Raised by repositories when a unique constraint is violated (race-safe). */
export class UniqueConstraintError extends Error {
  constructor(message = 'Unique constraint violation') {
    super(message);
    this.name = 'UniqueConstraintError';
  }
}
