import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { publicSubmissionRateLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as customToursService from './custom-tours.service';
import * as quotationsService from '@/modules/quotations/quotations.service';
import { createQuotationSchema } from '@/modules/quotations/quotations.schema';
import {
  adminCustomTourQuerySchema,
  customTourIdParamSchema,
  customTourNoteSchema,
  publicCustomTourSchema,
  updateCustomTourSchema,
  updateCustomTourStatusSchema,
} from './custom-tours.schema';

export const publicCustomToursRouter = Router();

publicCustomToursRouter.post(
  '/',
  publicSubmissionRateLimiter,
  validate({ body: publicCustomTourSchema }),
  asyncHandler(async (req, res) => {
    const created = await customToursService.submitPublicCustomTour(req.body);
    return sendCreated(res, created, 'Custom tour request submitted successfully');
  })
);

export const adminCustomToursRouter = Router();

adminCustomToursRouter.use(authenticate);

adminCustomToursRouter.get(
  '/',
  requirePermission('bookings:read'),
  validate({ query: adminCustomTourQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      status?: never;
    };
    const { items, total } = await customToursService.listCustomToursAdmin(query);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminCustomToursRouter.get(
  '/:id',
  requirePermission('bookings:read'),
  validate({ params: customTourIdParamSchema }),
  asyncHandler(async (req, res) => {
    const reqItem = await customToursService.getCustomTourByIdAdmin(String(req.params.id));
    return sendSuccess(res, reqItem);
  })
);

adminCustomToursRouter.patch(
  '/:id',
  requirePermission('bookings:write'),
  validate({ params: customTourIdParamSchema, body: updateCustomTourSchema }),
  asyncHandler(async (req, res) => {
    const updated = await customToursService.updateCustomTourAdmin(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Custom tour request updated');
  })
);

adminCustomToursRouter.patch(
  '/:id/status',
  requirePermission('bookings:write'),
  validate({ params: customTourIdParamSchema, body: updateCustomTourStatusSchema }),
  asyncHandler(async (req, res) => {
    const updated = await customToursService.updateCustomTourStatus(
      String(req.params.id),
      req.body.status,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Custom tour status updated');
  })
);

adminCustomToursRouter.post(
  '/:id/notes',
  requirePermission('bookings:write'),
  validate({ params: customTourIdParamSchema, body: customTourNoteSchema }),
  asyncHandler(async (req, res) => {
    const note = await customToursService.addCustomTourNote(
      String(req.params.id),
      req.body.note,
      req.user!.id
    );
    return sendCreated(res, note, 'Internal note added');
  })
);

adminCustomToursRouter.post(
  '/:id/quotations',
  requirePermission('quotations:write'),
  validate({
    params: customTourIdParamSchema,
    body: createQuotationSchema.partial({ customerId: true }),
  }),
  asyncHandler(async (req, res) => {
    const customReq = await customToursService.getCustomTourByIdAdmin(String(req.params.id));
    const quote = await quotationsService.createQuotation(
      {
        ...req.body,
        customerId: req.body.customerId || customReq.customerId,
        customTourRequestId: customReq.id,
      },
      req.user!.id
    );
    return sendCreated(res, quote, 'Quotation created from custom tour request');
  })
);
