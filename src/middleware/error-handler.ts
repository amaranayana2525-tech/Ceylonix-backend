import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '@/shared/errors/AppError';
import { logger } from '@/config/logger';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      error: {
        code: err.code,
        details: err.details || [],
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(422).json({
      success: false,
      message: 'Validation failed',
      error: {
        code: 'VALIDATION_ERROR',
        details: err.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'A record with the provided unique identifier already exists',
        error: { code: 'UNIQUE_CONSTRAINT', details: [] },
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        success: false,
        message: 'Requested record was not found',
        error: { code: 'NOT_FOUND', details: [] },
      });
    }
    if (err.code === 'P2003') {
      return res.status(409).json({
        success: false,
        message: 'Operation blocked by an existing relational reference',
        error: { code: 'FOREIGN_KEY_CONSTRAINT', details: [] },
      });
    }
    if (err.code === 'P2024' || err.code === 'P2028') {
      return res.status(503).json({
        success: false,
        message: 'Database operation timed out. Please try again.',
        error: { code: 'DATABASE_TIMEOUT', details: [] },
      });
    }
  }

  if (err instanceof Error && err.message.includes('CORS policy')) {
    return res.status(403).json({
      success: false,
      message: 'Origin forbidden by CORS policy',
      error: { code: 'CORS_FORBIDDEN', details: [] },
    });
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    return res.status(413).json({
      success: false,
      message: 'Uploaded file exceeds the 10 MB size limit',
      error: { code: 'PAYLOAD_TOO_LARGE', details: [] },
    });
  }

  logger.error({ err, requestId: req.requestId, path: req.originalUrl }, 'Unhandled server error');

  return res.status(500).json({
    success: false,
    message: 'An unexpected internal error occurred',
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      details: [],
    },
  });
}
