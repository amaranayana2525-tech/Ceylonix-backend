import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import pinoHttp from 'pino-http';
import { logger } from '@/config/logger';

export const requestIdMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const incomingId = req.header('X-Request-Id');
  const requestId = incomingId && incomingId.length <= 128 ? incomingId : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
};

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as Request).requestId || crypto.randomUUID(),
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
});
