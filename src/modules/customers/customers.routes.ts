import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { paginationQuerySchema } from '@/shared/utils/pagination';
import { sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as customersService from './customers.service';

const customerListQuerySchema = paginationQuerySchema.extend({
  vipTier: z.string().trim().optional(),
});

const customerIdSchema = z.object({ id: z.string().uuid() });

const updateCustomerSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  country: z.string().trim().max(80).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  whatsapp: z.string().trim().max(40).nullable().optional(),
  vipTier: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('customers:read'),
  validate({ query: customerListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      vipTier?: string;
    };
    const { items, total } = await customersService.listCustomersAdmin(query);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

router.get(
  '/:id',
  requirePermission('customers:read'),
  validate({ params: customerIdSchema }),
  asyncHandler(async (req, res) => {
    const customer = await customersService.getCustomerByIdAdmin(String(req.params.id));
    return sendSuccess(res, customer);
  })
);

router.patch(
  '/:id',
  requirePermission('customers:write'),
  validate({ params: customerIdSchema, body: updateCustomerSchema }),
  asyncHandler(async (req, res) => {
    const updated = await customersService.updateCustomerAdmin(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Customer updated successfully');
  })
);

router.get(
  '/:id/bookings',
  requirePermission('customers:read'),
  validate({ params: customerIdSchema }),
  asyncHandler(async (req, res) => {
    const bookings = await customersService.getCustomerBookingsAdmin(String(req.params.id));
    return sendSuccess(res, bookings);
  })
);

export default router;
