import { Prisma } from '@prisma/client';
import { prisma } from '@/config/database';
import { logger } from '@/config/logger';

export interface AuditInput {
  userId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: input.userId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata,
        ipAddress: input.ipAddress,
      },
    });
  } catch (err) {
    logger.warn({ err, audit: input }, 'Non-blocking audit log write failed');
  }
}
