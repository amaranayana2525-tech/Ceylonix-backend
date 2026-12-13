import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as vehiclesService from './vehicles.service';
import {
  updateVehicleSchema,
  vehicleBodySchema,
  vehicleIdParamSchema,
  vehicleListQuerySchema,
} from './vehicles.schema';

export const publicVehiclesRouter = Router();

/**
 * Exposes public vehicle categories ONLY.
 * Never exposes registration identifiers or private fleet dispatch data.
 */
publicVehiclesRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const categories = await vehiclesService.listPublicVehicleCategories();
    return sendSuccess(res, categories);
  })
);

export const adminVehiclesRouter = Router();

adminVehiclesRouter.use(authenticate);

adminVehiclesRouter.get(
  '/',
  requirePermission('fleet:read'),
  validate({ query: vehicleListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      categoryId?: string;
      availabilityStatus?: never;
      active?: boolean;
    };
    const { items, total } = await vehiclesService.listVehiclesAdmin(query);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminVehiclesRouter.post(
  '/',
  requirePermission('fleet:write'),
  validate({ body: vehicleBodySchema }),
  asyncHandler(async (req, res) => {
    const created = await vehiclesService.createVehicle(req.body, req.user!.id);
    return sendCreated(res, created, 'Vehicle created successfully');
  })
);

adminVehiclesRouter.get(
  '/:id',
  requirePermission('fleet:read'),
  validate({ params: vehicleIdParamSchema }),
  asyncHandler(async (req, res) => {
    const vehicle = await vehiclesService.getVehicleByIdAdmin(String(req.params.id));
    return sendSuccess(res, vehicle);
  })
);

adminVehiclesRouter.patch(
  '/:id',
  requirePermission('fleet:write'),
  validate({ params: vehicleIdParamSchema, body: updateVehicleSchema }),
  asyncHandler(async (req, res) => {
    const updated = await vehiclesService.updateVehicle(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Vehicle updated successfully');
  })
);

adminVehiclesRouter.delete(
  '/:id',
  requirePermission('fleet:write'),
  validate({ params: vehicleIdParamSchema }),
  asyncHandler(async (req, res) => {
    await vehiclesService.deleteVehicle(String(req.params.id), req.user!.id);
    return sendSuccess(res, { deleted: true }, 'Vehicle deleted successfully');
  })
);
