import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as usersService from './users.service';
import {
  createUserSchema,
  idParamSchema,
  updateUserRoleSchema,
  updateUserSchema,
  updateUserStatusSchema,
  userListQuerySchema,
} from './users.schema';

const router = Router();

router.use(authenticate, requirePermission('users:manage'));

router.get(
  '/',
  validate({ query: userListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      role?: never;
      status?: never;
    };
    const { items, total } = await usersService.listUsers(query);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

router.post(
  '/',
  validate({ body: createUserSchema }),
  asyncHandler(async (req, res) => {
    const user = await usersService.createUser(req.body, {
      id: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    return sendCreated(res, user, 'Admin user created successfully');
  })
);

router.get(
  '/:id',
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const user = await usersService.getUserById(String(req.params.id));
    return sendSuccess(res, user);
  })
);

router.patch(
  '/:id',
  validate({ params: idParamSchema, body: updateUserSchema }),
  asyncHandler(async (req, res) => {
    const user = await usersService.updateUser(String(req.params.id), req.body, req.user!.id);
    return sendSuccess(res, user, 'User updated successfully');
  })
);

router.patch(
  '/:id/role',
  validate({ params: idParamSchema, body: updateUserRoleSchema }),
  asyncHandler(async (req, res) => {
    const user = await usersService.updateUserRole(String(req.params.id), req.body.role, {
      id: req.user!.id,
      role: req.user!.role,
    });
    return sendSuccess(res, user, 'User role updated successfully');
  })
);

router.patch(
  '/:id/status',
  validate({ params: idParamSchema, body: updateUserStatusSchema }),
  asyncHandler(async (req, res) => {
    const user = await usersService.updateUserStatus(
      String(req.params.id),
      req.body.status,
      req.user!.id
    );
    return sendSuccess(res, user, 'User status updated successfully');
  })
);

export default router;
