import type { NextFunction, Request, Response } from 'express';
import { AdminRole } from '@prisma/client';
import { ForbiddenError, UnauthorizedError } from '@/shared/errors/AppError';
import { hasPermission, type Permission } from '@/shared/constants/permissions';

export function requireRoles(...roles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new ForbiddenError('Insufficient role privileges for this operation'));
    }
    return next();
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (!hasPermission(req.user.role, permission)) {
      return next(
        new ForbiddenError(`Role ${req.user.role} lacks required permission: ${permission}`)
      );
    }
    return next();
  };
}
