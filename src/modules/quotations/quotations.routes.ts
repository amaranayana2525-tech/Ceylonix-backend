import { Router } from 'express';
import { QuotationStatus } from '@prisma/client';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { publicSubmissionRateLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as quotationsService from './quotations.service';
import {
  adminQuotationQuerySchema,
  createQuotationSchema,
  quotationIdParamSchema,
  quotationTokenParamSchema,
  respondQuotationSchema,
  sendQuotationSchema,
  updateQuotationSchema,
} from './quotations.schema';

export const publicQuotationsRouter = Router();

publicQuotationsRouter.get(
  '/:token',
  validate({ params: quotationTokenParamSchema }),
  asyncHandler(async (req, res) => {
    const quotation = await quotationsService.getPublicQuotationByToken(String(req.params.token));
    return sendSuccess(res, quotation);
  })
);

publicQuotationsRouter.post(
  '/:token/respond',
  publicSubmissionRateLimiter,
  validate({ params: quotationTokenParamSchema, body: respondQuotationSchema }),
  asyncHandler(async (req, res) => {
    const updated = await quotationsService.respondToPublicQuotation(
      String(req.params.token),
      req.body.action,
      req.body.reason
    );
    return sendSuccess(res, updated, `Quotation ${req.body.action.toLowerCase()}ed`);
  })
);

export const adminQuotationsRouter = Router();

adminQuotationsRouter.use(authenticate);

adminQuotationsRouter.get(
  '/',
  requirePermission('quotations:read'),
  validate({ query: adminQuotationQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      status?: QuotationStatus;
      customerId?: string;
    };
    const { items, total } = await quotationsService.listQuotationsAdmin(query);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminQuotationsRouter.post(
  '/',
  requirePermission('quotations:write'),
  validate({ body: createQuotationSchema }),
  asyncHandler(async (req, res) => {
    const created = await quotationsService.createQuotation(req.body, req.user!.id, req.ip);
    return sendCreated(res, created, 'Quotation created');
  })
);

adminQuotationsRouter.get(
  '/:id',
  requirePermission('quotations:read'),
  validate({ params: quotationIdParamSchema }),
  asyncHandler(async (req, res) => {
    const quotation = await quotationsService.getQuotationByIdAdmin(String(req.params.id));
    return sendSuccess(res, quotation);
  })
);

adminQuotationsRouter.patch(
  '/:id',
  requirePermission('quotations:write'),
  validate({ params: quotationIdParamSchema, body: updateQuotationSchema }),
  asyncHandler(async (req, res) => {
    const updated = await quotationsService.updateQuotationAdmin(
      String(req.params.id),
      req.body,
      req.user!.id,
      req.ip
    );
    return sendSuccess(res, updated, 'Quotation updated');
  })
);

adminQuotationsRouter.post(
  '/:id/send',
  requirePermission('quotations:write'),
  validate({ params: quotationIdParamSchema, body: sendQuotationSchema }),
  asyncHandler(async (req, res) => {
    const sent = await quotationsService.sendQuotationAdmin(
      String(req.params.id),
      req.body,
      req.user!.id,
      req.ip
    );
    return sendSuccess(res, sent, 'Quotation sent to customer');
  })
);
