import { PrismaClient } from '@prisma/client';
import { env } from './env';
import { logger } from './logger';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    transactionOptions: {
      maxWait: 30_000,
      timeout: 60_000,
    },
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * Verifies live connectivity to Neon PostgreSQL without exposing credentials.
 */
export async function checkDatabaseReadiness(): Promise<{ ok: boolean; error?: string }> {
  if (!env.DATABASE_URL) {
    return { ok: false, error: 'DATABASE_URL not configured' };
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true };
  } catch (err) {
    logger.warn({ err }, 'Database readiness probe failed');
    return { ok: false, error: 'Database unreachable' };
  }
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
