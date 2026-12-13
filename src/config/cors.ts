import type { CorsOptions } from 'cors';
import { env } from './env';

export function getAllowedOrigins(): string[] {
  return env.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    const allowed = getAllowedOrigins();
    const normalizedOrigin = origin ? origin.replace(/\/+$/, '') : undefined;
    // Allow non-browser clients (curl, Postman, server-to-server) when origin is absent
    if (!normalizedOrigin || allowed.includes(normalizedOrigin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} is not allowed by CORS policy`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key'],
  exposedHeaders: ['X-Request-Id'],
};
