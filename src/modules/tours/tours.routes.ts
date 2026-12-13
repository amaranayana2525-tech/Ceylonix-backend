import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as toursService from './tours.service';
import {
  publishToggleSchema,
  tourBodySchema,
  tourIdParamSchema,
  tourListQuerySchema,
  tourSlugParamSchema,
  updateTourSchema,
} from './tours.schema';

export const publicToursRouter = Router();

publicToursRouter.get(
  '/',
  validate({ query: tourListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      category?: string;
      featured?: boolean;
    };
    const { items, total } = await toursService.listTours(query, true);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

publicToursRouter.get(
  '/:slug',
  validate({ params: tourSlugParamSchema }),
  asyncHandler(async (req, res) => {
    const tour = await toursService.getTourBySlugPublic(String(req.params.slug));
    return sendSuccess(res, tour);
  })
);

export const adminToursRouter = Router();

adminToursRouter.use(authenticate);

adminToursRouter.get(
  '/',
  requirePermission('catalog:read'),
  validate({ query: tourListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      category?: string;
      featured?: boolean;
      published?: boolean;
    };
    const { items, total } = await toursService.listTours(query, false);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminToursRouter.post(
  '/',
  requirePermission('catalog:write'),
  validate({ body: tourBodySchema }),
  asyncHandler(async (req, res) => {
    const created = await toursService.createTour(req.body, req.user!.id);
    return sendCreated(res, created, 'Day tour created successfully');
  })
);

adminToursRouter.get(
  '/:id',
  requirePermission('catalog:read'),
  validate({ params: tourIdParamSchema }),
  asyncHandler(async (req, res) => {
    const tour = await toursService.getTourByIdAdmin(String(req.params.id));
    return sendSuccess(res, tour);
  })
);

adminToursRouter.patch(
  '/:id',
  requirePermission('catalog:write'),
  validate({ params: tourIdParamSchema, body: updateTourSchema }),
  asyncHandler(async (req, res) => {
    const updated = await toursService.updateTour(String(req.params.id), req.body, req.user!.id);
    return sendSuccess(res, updated, 'Day tour updated successfully');
  })
);

adminToursRouter.patch(
  '/:id/publish',
  requirePermission('catalog:write'),
  validate({ params: tourIdParamSchema, body: publishToggleSchema }),
  asyncHandler(async (req, res) => {
    const updated = await toursService.toggleTourPublish(
      String(req.params.id),
      req.body.published,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Day tour publication status updated');
  })
);

adminToursRouter.delete(
  '/:id',
  requirePermission('catalog:write'),
  validate({ params: tourIdParamSchema }),
  asyncHandler(async (req, res) => {
    await toursService.deleteTour(String(req.params.id), req.user!.id);
    return sendSuccess(res, { deleted: true }, 'Day tour deleted successfully');
  })
);
