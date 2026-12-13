import type { Response } from 'express';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  total: number
): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  message = 'Request completed successfully',
  meta: Record<string, unknown> = {},
  statusCode = 200
) {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
    meta,
  });
}

export function sendCreated<T>(
  res: Response,
  data: T,
  message = 'Resource created successfully',
  meta: Record<string, unknown> = {}
) {
  return sendSuccess(res, data, message, meta, 201);
}

export function sendPaginated<T>(
  res: Response,
  data: T[],
  page: number,
  limit: number,
  total: number,
  message = 'Request completed successfully'
) {
  return sendSuccess(res, data, message, {
    pagination: buildPaginationMeta(page, limit, total),
  });
}
