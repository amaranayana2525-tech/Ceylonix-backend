import crypto from 'crypto';
import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { ForbiddenError, UnauthorizedError } from '@/shared/errors/AppError';
import {
  generateSecureToken,
  hashPassword,
  sha256,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '@/shared/utils/crypto';
import { recordAuditLog } from '@/modules/audit/audit.service';
import { queueEmailNotification } from '@/modules/notifications/notification.service';
import { normalizeEmail } from '@/shared/utils/reference';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function loginAdmin(params: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const email = normalizeEmail(params.email);
  const user = await prisma.user.findFirst({
    where: { email, deletedAt: null },
  });

  if (!user) {
    throw new UnauthorizedError('Invalid email or password');
  }

  if (user.status !== 'ACTIVE') {
    throw new ForbiddenError('Account is inactive or suspended');
  }

  const valid = await verifyPassword(params.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const familyId = crypto.randomUUID();
  const jti = crypto.randomUUID();

  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  });

  const refreshToken = signRefreshToken({
    sub: user.id,
    familyId,
    jti,
  });

  await prisma.$transaction([
    prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    }),
  ]);

  await recordAuditLog({
    userId: user.id,
    action: 'ADMIN_LOGIN',
    entityType: 'User',
    entityId: user.id,
    ipAddress: params.ipAddress,
  });

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      status: user.status,
    },
  };
}

export async function rotateRefreshToken(params: {
  refreshToken: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  let payload;
  try {
    payload = verifyRefreshToken(params.refreshToken);
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }

  const tokenHash = sha256(params.refreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!existing) {
    throw new UnauthorizedError('Refresh token not recognized');
  }

  // Reuse detection: if an already-revoked token is replayed, revoke the entire token family.
  if (existing.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog({
      userId: existing.userId,
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
      entityType: 'RefreshToken',
      entityId: existing.id,
      ipAddress: params.ipAddress,
    });
    throw new UnauthorizedError('Refresh token reuse detected; session revoked');
  }

  if (existing.expiresAt < new Date() || existing.user.status !== 'ACTIVE' || existing.user.deletedAt) {
    throw new UnauthorizedError('Refresh token expired or user inactive');
  }

  const newJti = crypto.randomUUID();
  const nextAccessToken = signAccessToken({
    sub: existing.user.id,
    email: existing.user.email,
    role: existing.user.role,
  });
  const nextRefreshToken = signRefreshToken({
    sub: existing.user.id,
    familyId: existing.familyId,
    jti: newJti,
  });
  const nextHash = sha256(nextRefreshToken);

  await prisma.$transaction([
    prisma.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedBy: nextHash,
      },
    }),
    prisma.refreshToken.create({
      data: {
        userId: existing.user.id,
        tokenHash: nextHash,
        familyId: existing.familyId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      },
    }),
  ]);

  return {
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
    user: {
      id: existing.user.id,
      fullName: existing.user.fullName,
      email: existing.user.email,
      role: existing.user.role,
      status: existing.user.status,
    },
  };
}

export async function logoutAdmin(params: { refreshToken?: string; userId?: string }) {
  if (params.refreshToken) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(params.refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } else if (params.userId) {
    await prisma.refreshToken.updateMany({
      where: { userId: params.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export async function requestPasswordReset(emailInput: string) {
  const email = normalizeEmail(emailInput);
  const user = await prisma.user.findFirst({
    where: { email, deletedAt: null, status: 'ACTIVE' },
  });

  if (!user) {
    return { accepted: true };
  }

  const rawToken = generateSecureToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
    },
  });

  await queueEmailNotification({
    template: 'PASSWORD_RESET',
    recipient: user.email,
    variables: {
      resetUrl: `${env.PUBLIC_PORTAL_URL}/admin/reset-password?token=${rawToken}`,
    },
  });

  await recordAuditLog({
    userId: user.id,
    action: 'PASSWORD_RESET_REQUESTED',
    entityType: 'User',
    entityId: user.id,
  });

  return { accepted: true };
}

export async function resetPasswordWithToken(token: string, newPassword: string) {
  const tokenHash = sha256(token);
  const resetRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (!resetRecord || resetRecord.usedAt || resetRecord.expiresAt < new Date()) {
    throw new UnauthorizedError('Password reset token is invalid or expired');
  }

  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: resetRecord.userId },
      data: { passwordHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: resetRecord.id },
      data: { usedAt: new Date() },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: resetRecord.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await recordAuditLog({
    userId: resetRecord.userId,
    action: 'PASSWORD_RESET_COMPLETED',
    entityType: 'User',
    entityId: resetRecord.userId,
  });
}

export async function getCurrentAdminProfile(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new UnauthorizedError('Admin user not found');
  }
  return user;
}
