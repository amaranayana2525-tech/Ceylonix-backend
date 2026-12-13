import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as packagesService from './packages.service';
import {
  packageBodySchema,
  packageIdParamSchema,
  packageListQuerySchema,
  packageSlugParamSchema,
  publishPackageSchema,
  reorderDaysSchema,
  updatePackageSchema,
} from './packages.schema';

export const publicPackagesRouter = Router();

publicPackagesRouter.get(
  '/',
  validate({ query: packageListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      featured?: boolean;
      customizable?: boolean;
    };
    const { items, total } = await packagesService.listPackages(query, true);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

publicPackagesRouter.get(
  '/:slug',
  validate({ params: packageSlugParamSchema }),
  asyncHandler(async (req, res) => {
    const pkg = await packagesService.getPackageBySlugPublic(String(req.params.slug));
    return sendSuccess(res, pkg);
  })
);

export const adminPackagesRouter = Router();

adminPackagesRouter.use(authenticate);

adminPackagesRouter.get(
  '/',
  requirePermission('catalog:read'),
  validate({ query: packageListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      featured?: boolean;
      published?: boolean;
      customizable?: boolean;
    };
    const { items, total } = await packagesService.listPackages(query, false);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminPackagesRouter.post(
  '/',
  requirePermission('catalog:write'),
  validate({ body: packageBodySchema }),
  asyncHandler(async (req, res) => {
    const created = await packagesService.createPackage(req.body, req.user!.id);
    return sendCreated(res, created, 'Tour package created successfully');
  })
);

adminPackagesRouter.get(
  '/:id',
  requirePermission('catalog:read'),
  validate({ params: packageIdParamSchema }),
  asyncHandler(async (req, res) => {
    const pkg = await packagesService.getPackageByIdAdmin(String(req.params.id));
    return sendSuccess(res, pkg);
  })
);

adminPackagesRouter.patch(
  '/:id',
  requirePermission('catalog:write'),
  validate({ params: packageIdParamSchema, body: updatePackageSchema }),
  asyncHandler(async (req, res) => {
    const updated = await packagesService.updatePackage(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Tour package updated successfully');
  })
);

adminPackagesRouter.patch(
  '/:id/days/reorder',
  requirePermission('catalog:write'),
  validate({ params: packageIdParamSchema, body: reorderDaysSchema }),
  asyncHandler(async (req, res) => {
    const updated = await packagesService.reorderPackageDays(
      String(req.params.id),
      req.body.dayIds,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Package itinerary days reordered');
  })
);

adminPackagesRouter.patch(
  '/:id/publish',
  requirePermission('catalog:write'),
  validate({ params: packageIdParamSchema, body: publishPackageSchema }),
  asyncHandler(async (req, res) => {
    const updated = await packagesService.togglePackagePublish(
      String(req.params.id),
      req.body.published,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Package publication status updated');
  })
);

adminPackagesRouter.delete(
  '/:id',
  requirePermission('catalog:write'),
  validate({ params: packageIdParamSchema }),
  asyncHandler(async (req, res) => {
    await packagesService.deletePackage(String(req.params.id), req.user!.id);
    return sendSuccess(res, { deleted: true }, 'Tour package deleted successfully');
  })
);
