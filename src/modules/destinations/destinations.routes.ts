import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as destinationsService from './destinations.service';
import {
  destinationBodySchema,
  destinationQuerySchema,
  slugParamSchema,
  updateDestinationSchema,
  uuidParamSchema,
} from './destinations.schema';

export const publicDestinationsRouter = Router();

publicDestinationsRouter.get(
  '/',
  validate({ query: destinationQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      region?: string;
    };
    const { items, total } = await destinationsService.listDestinations(query, true);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

publicDestinationsRouter.get(
  '/:slug',
  validate({ params: slugParamSchema }),
  asyncHandler(async (req, res) => {
    const dest = await destinationsService.getDestinationBySlugPublic(String(req.params.slug));
    return sendSuccess(res, dest);
  })
);

export const adminDestinationsRouter = Router();

adminDestinationsRouter.use(authenticate);

adminDestinationsRouter.get(
  '/',
  requirePermission('catalog:read'),
  validate({ query: destinationQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      region?: string;
      published?: boolean;
    };
    const { items, total } = await destinationsService.listDestinations(query, false);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminDestinationsRouter.post(
  '/',
  requirePermission('catalog:write'),
  validate({ body: destinationBodySchema }),
  asyncHandler(async (req, res) => {
    const created = await destinationsService.createDestination(req.body, req.user!.id);
    return sendCreated(res, created, 'Destination created successfully');
  })
);

adminDestinationsRouter.get(
  '/:id',
  requirePermission('catalog:read'),
  validate({ params: uuidParamSchema }),
  asyncHandler(async (req, res) => {
    const dest = await destinationsService.getDestinationByIdAdmin(String(req.params.id));
    return sendSuccess(res, dest);
  })
);

adminDestinationsRouter.patch(
  '/:id',
  requirePermission('catalog:write'),
  validate({ params: uuidParamSchema, body: updateDestinationSchema }),
  asyncHandler(async (req, res) => {
    const updated = await destinationsService.updateDestination(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Destination updated successfully');
  })
);

adminDestinationsRouter.delete(
  '/:id',
  requirePermission('catalog:write'),
  validate({ params: uuidParamSchema }),
  asyncHandler(async (req, res) => {
    await destinationsService.deleteDestination(String(req.params.id), req.user!.id);
    return sendSuccess(res, { deleted: true }, 'Destination deleted successfully');
  })
);
