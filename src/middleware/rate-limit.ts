import rateLimit from 'express-rate-limit';
import { env } from '@/config/env';

const skipInTest = () => env.NODE_ENV === 'test';

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again later.',
    error: { code: 'RATE_LIMIT_EXCEEDED', details: [] },
  },
});

export const publicSubmissionRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: {
    success: false,
    message: 'Too many requests submitted. Please wait before trying again.',
    error: { code: 'RATE_LIMIT_EXCEEDED', details: [] },
  },
});

export const generalApiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: {
    success: false,
    message: 'Rate limit exceeded.',
    error: { code: 'RATE_LIMIT_EXCEEDED', details: [] },
  },
});
