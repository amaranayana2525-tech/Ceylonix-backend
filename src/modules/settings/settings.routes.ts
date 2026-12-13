import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/config/database';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { recordAuditLog } from '@/modules/audit/audit.service';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendSuccess } from '@/shared/utils/response';

const updateSettingsSchema = z.object({
  settings: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(100),
        value: z.unknown(),
      })
    )
    .min(1),
});

export const adminSettingsRouter = Router();

adminSettingsRouter.use(authenticate);

adminSettingsRouter.get(
  '/',
  requirePermission('settings:manage'),
  asyncHandler(async (_req, res) => {
    const rows = await prisma.siteSetting.findMany({ orderBy: { key: 'asc' } });
    const map: Record<string, unknown> = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }
    return sendSuccess(res, { items: rows, map });
  })
);

adminSettingsRouter.patch(
  '/',
  requirePermission('settings:manage'),
  validate({ body: updateSettingsSchema }),
  asyncHandler(async (req, res) => {
    const entries = req.body.settings as { key: string; value: unknown }[];
    const updated = await prisma.$transaction(
      entries.map((entry) =>
        prisma.siteSetting.upsert({
          where: { key: entry.key },
          create: {
            key: entry.key,
            value: entry.value as Prisma.InputJsonValue,
          },
          update: {
            value: entry.value as Prisma.InputJsonValue,
          },
        })
      )
    );

    await recordAuditLog({
      userId: req.user!.id,
      action: 'SETTINGS_UPDATE',
      entityType: 'SiteSetting',
      metadata: { keys: entries.map((e) => e.key) },
      ipAddress: req.ip,
    });

    return sendSuccess(res, updated, 'Settings updated');
  })
);

adminSettingsRouter.get(
  '/notifications',
  requirePermission('bookings:read'),
  asyncHandler(async (req, res) => {
    const unreadOnly = req.query.unreadOnly === 'true';
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: unreadOnly ? { isRead: false } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.notification.count({ where: { isRead: false } }),
    ]);

    return sendSuccess(res, { notifications, unreadCount });
  })
);

adminSettingsRouter.patch(
  '/notifications/:id/read',
  requirePermission('bookings:read'),
  validate({ params: z.object({ id: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const updated = await prisma.notification.update({
      where: { id: String(req.params.id) },
      data: { isRead: true },
    });
    return sendSuccess(res, updated, 'Notification marked as read');
  })
);
