import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '@/config/database';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendSuccess } from '@/shared/utils/response';
import { NotFoundError } from '@/shared/errors/AppError';
import { recordAuditLog } from '@/modules/audit/audit.service';

const driverSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(40),
  sltdaBadge: z.string().trim().max(80).optional().nullable(),
  languages: z.array(z.string().trim().min(1)).default(['English']),
  active: z.boolean().default(true),
});

const driverIdSchema = z.object({ id: z.string().uuid() });

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('fleet:read'),
  asyncHandler(async (_req, res) => {
    const drivers = await prisma.driver.findMany({
      where: { deletedAt: null },
      orderBy: { fullName: 'asc' },
    });
    return sendSuccess(res, drivers);
  })
);

router.post(
  '/',
  requirePermission('fleet:write'),
  validate({ body: driverSchema }),
  asyncHandler(async (req, res) => {
    const created = await prisma.driver.create({ data: req.body });
    await recordAuditLog({
      userId: req.user!.id,
      action: 'DRIVER_CREATED',
      entityType: 'Driver',
      entityId: created.id,
    });
    return sendCreated(res, created, 'Driver profile created');
  })
);

router.patch(
  '/:id',
  requirePermission('fleet:write'),
  validate({ params: driverIdSchema, body: driverSchema.partial() }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.driver.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Driver not found');
    const updated = await prisma.driver.update({
      where: { id },
      data: req.body,
    });
    return sendSuccess(res, updated, 'Driver profile updated');
  })
);

export default router;
