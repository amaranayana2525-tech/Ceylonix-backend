import type { NextFunction, Request, Response } from 'express';
import { prisma } from '@/config/database';
import { UnauthorizedError } from '@/shared/errors/AppError';
import { verifyAccessToken } from '@/shared/utils/crypto';

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    let token = '';

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.ceylonix_access_token) {
      token = String(req.cookies.ceylonix_access_token);
    }

    if (!token) {
      return next(new UnauthorizedError('Authentication token is missing'));
    }

    const payload = verifyAccessToken(token);
    const user = await prisma.user.findFirst({
      where: {
        id: payload.sub,
        deletedAt: null,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      return next(new UnauthorizedError('User account is inactive or unavailable'));
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    };

    return next();
  } catch {
    return next(new UnauthorizedError('Invalid or expired access token'));
  }
}
