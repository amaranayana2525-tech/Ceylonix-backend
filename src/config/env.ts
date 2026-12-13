import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const isProd = process.env.NODE_ENV === 'production';
const isRailway = Boolean(
  process.env.RAILWAY_ENVIRONMENT ||
    process.env.RAILWAY_PROJECT_ID ||
    process.env.RAILWAY_PUBLIC_DOMAIN ||
    process.env.RAILWAY_SERVICE_ID
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(4000)),
    HOST: z
      .preprocess(
        emptyToUndefined,
        z.string().min(1).default(isProd || isRailway ? '0.0.0.0' : '127.0.0.1')
      )
      .transform((val) => {
        const normalized = val.trim();
        if (isRailway && (normalized === '127.0.0.1' || normalized === 'localhost')) {
          return '0.0.0.0';
        }
        return normalized;
      }),
    API_PREFIX: z.string().default('/api/v1'),
    BUSINESS_TIMEZONE: z.string().default('Asia/Colombo'),

    DATABASE_URL: z.string().default(''),
    DIRECT_URL: z.string().default(''),

    CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),

    JWT_ACCESS_SECRET: z
      .string()
      .default('dev-only-access-secret-change-in-production-32chars'),
    JWT_REFRESH_SECRET: z
      .string()
      .default('dev-only-refresh-secret-change-in-production-32chars'),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
    COOKIE_SECURE: z
      .preprocess(emptyToUndefined, z.string().optional())
      .transform((val) => (val !== undefined ? val.trim().toLowerCase() === 'true' : isProd)),

    R2_ACCOUNT_ID: z.string().default(''),
    R2_ACCESS_KEY_ID: z.string().default(''),
    R2_SECRET_ACCESS_KEY: z.string().default(''),
    R2_BUCKET_NAME: z.string().default('ceylonix-media'),
    R2_ENDPOINT: z.string().default(''),
    R2_PUBLIC_BASE_URL: z.string().default(''),

    INITIAL_ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
    INITIAL_ADMIN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
    INITIAL_ADMIN_NAME: z.string().default('Ceylonix Super Admin'),

    EMAIL_PROVIDER: z.string().default(''),
    EMAIL_API_KEY: z.string().default(''),
    EMAIL_WEBHOOK_URL: z.string().default(''),
    EMAIL_WEBHOOK_SECRET: z.string().default(''),
    SMTP_HOST: z.string().default('smtp.gmail.com'),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: z
      .string()
      .optional()
      .transform((val) => val === 'true'),
    SMTP_USER: z.string().default(''),
    SMTP_PASS: z.string().default(''),
    EMAIL_FROM: z.string().default('concierge@ceylonixdrive.com'),
    ADMIN_NOTIFICATION_EMAIL: z.string().default('dispatch@ceylonixdrive.com'),
    PUBLIC_PORTAL_URL: z.string().default('http://localhost:3000'),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production',
        });
      }
      if (data.JWT_ACCESS_SECRET.startsWith('dev-only-') || data.JWT_ACCESS_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'Production JWT_ACCESS_SECRET must be a strong 32+ character secret',
        });
      }
      if (data.JWT_REFRESH_SECRET.startsWith('dev-only-') || data.JWT_REFRESH_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'Production JWT_REFRESH_SECRET must be a strong 32+ character secret',
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
