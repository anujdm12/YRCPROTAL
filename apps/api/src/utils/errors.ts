import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }

  // PostgreSQL unique violation or foreign key error
  const pgErr = err as { code?: string; detail?: string; constraint?: string; message?: string };
  if (pgErr?.code === '23505') {
    res.status(409).json({
      success: false,
      error: {
        code: 'DUPLICATE_RECORD',
        message: 'A record with this unique identifier already exists.',
        details: pgErr.constraint,
      },
    });
    return;
  }
  if (pgErr?.code === '23503') {
    res.status(400).json({
      success: false,
      error: {
        code: 'REFERENCE_CONSTRAINT',
        message: 'Referenced institutional record does not exist or cannot be removed while linked.',
        details: pgErr.constraint,
      },
    });
    return;
  }

  console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err);
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected institutional system error occurred.',
    },
  });
}
