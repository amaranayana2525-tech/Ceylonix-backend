import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as transfersService from './transfers.service';
import {
  transferIdParamSchema,
  transferQuerySchema,
  transferRouteBodySchema,
  transferSlugParamSchema,
  updateTransferRouteSchema,
} from './transfers.schema';

export const publicTransfersRouter = Router();

publicTransfersRouter.get(
  '/routes',
  validate({ query: transferQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      popular?: boolean;
    };
    const { items, total } = await transfersService.listTransferRoutes(query, true);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

publicTransfersRouter.get(
  '/routes/:slug',
  validate({ params: transferSlugParamSchema }),
  asyncHandler(async (req, res) => {
    const route = await transfersService.getTransferRouteBySlugPublic(String(req.params.slug));
    return sendSuccess(res, route);
  })
);

publicTransfersRouter.get(
  '/vehicle-categories',
  asyncHandler(async (_req, res) => {
    const categories = await transfersService.listPublicVehicleCategoriesForTransfers();
    return sendSuccess(res, categories);
  })
);

export const adminTransfersRouter = Router();

adminTransfersRouter.use(authenticate);

adminTransfersRouter.get(
  '/routes',
  requirePermission('catalog:read'),
  validate({ query: transferQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      popular?: boolean;
      published?: boolean;
    };
    const { items, total } = await transfersService.listTransferRoutes(query, false);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminTransfersRouter.post(
  '/routes',
  requirePermission('catalog:write'),
  validate({ body: transferRouteBodySchema }),
  asyncHandler(async (req, res) => {
    const created = await transfersService.createTransferRoute(req.body, req.user!.id);
    return sendCreated(res, created, 'Airport transfer route created successfully');
  })
);

adminTransfersRouter.get(
  '/routes/:id',
  requirePermission('catalog:read'),
  validate({ params: transferIdParamSchema }),
  asyncHandler(async (req, res) => {
    const route = await transfersService.getTransferRouteByIdAdmin(String(req.params.id));
    return sendSuccess(res, route);
  })
);

adminTransfersRouter.patch(
  '/routes/:id',
  requirePermission('catalog:write'),
  validate({ params: transferIdParamSchema, body: updateTransferRouteSchema }),
  asyncHandler(async (req, res) => {
    const updated = await transfersService.updateTransferRoute(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Airport transfer route updated successfully');
  })
);

adminTransfersRouter.delete(
  '/routes/:id',
  requirePermission('catalog:write'),
  validate({ params: transferIdParamSchema }),
  asyncHandler(async (req, res) => {
    await transfersService.deleteTransferRoute(String(req.params.id), req.user!.id);
    return sendSuccess(res, { deleted: true }, 'Airport transfer route deleted successfully');
  })
);
