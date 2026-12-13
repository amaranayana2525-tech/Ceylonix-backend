import { AdminRole, UserStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const userListQuerySchema = paginationQuerySchema.extend({
  role: z.nativeEnum(AdminRole).optional(),
  status: z.nativeEnum(UserStatus).optional(),
});

export const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().max(40).optional(),
  password: z.string().min(10).max(128),
  role: z.nativeEnum(AdminRole).default('BOOKING_MANAGER'),
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
});

export const updateUserRoleSchema = z.object({
  role: z.nativeEnum(AdminRole),
});

export const updateUserStatusSchema = z.object({
  status: z.nativeEnum(UserStatus),
});

export const idParamSchema = z.object({
  id: z.string().uuid(),
});
