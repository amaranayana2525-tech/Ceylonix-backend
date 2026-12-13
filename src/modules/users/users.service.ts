import { AdminRole, Prisma, UserStatus } from '@prisma/client';
import { prisma } from '@/config/database';
import { ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors/AppError';
import { hashPassword } from '@/shared/utils/crypto';
import { getSkipTake } from '@/shared/utils/pagination';
import { normalizeEmail } from '@/shared/utils/reference';
import { recordAuditLog } from '@/modules/audit/audit.service';

const userSafeSelect = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export async function listUsers(query: {
  page: number;
  limit: number;
  search?: string;
  role?: AdminRole;
  status?: UserStatus;
}) {
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(query.role ? { role: query.role } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { fullName: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: userSafeSelect,
      orderBy: { createdAt: 'desc' },
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.user.count({ where }),
  ]);

  return { items, total };
}

export async function createUser(
  input: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    role: AdminRole;
  },
  actor: { id: string; role: AdminRole; ipAddress?: string }
) {
  if (input.role === 'SUPER_ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenError('Only a Super Admin can create another Super Admin');
  }

  const email = normalizeEmail(input.email);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && !existing.deletedAt) {
    throw new ConflictError('An admin user with this email already exists');
  }

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      fullName: input.fullName,
      email,
      phone: input.phone,
      passwordHash,
      role: input.role,
    },
    select: userSafeSelect,
  });

  await recordAuditLog({
    userId: actor.id,
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: user.id,
    metadata: { role: user.role },
    ipAddress: actor.ipAddress,
  });

  return user;
}

export async function getUserById(id: string) {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: userSafeSelect,
  });
  if (!user) throw new NotFoundError('Admin user not found');
  return user;
}

export async function updateUser(
  id: string,
  input: { fullName?: string; phone?: string | null },
  actorId: string
) {
  await getUserById(id);
  const updated = await prisma.user.update({
    where: { id },
    data: input,
    select: userSafeSelect,
  });
  await recordAuditLog({
    userId: actorId,
    action: 'USER_UPDATED',
    entityType: 'User',
    entityId: id,
  });
  return updated;
}

export async function updateUserRole(
  id: string,
  role: AdminRole,
  actor: { id: string; role: AdminRole }
) {
  const target = await getUserById(id);
  if ((role === 'SUPER_ADMIN' || target.role === 'SUPER_ADMIN') && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenError('Only a Super Admin can modify Super Admin roles');
  }

  const updated = await prisma.user.update({
    where: { id },
    data: { role },
    select: userSafeSelect,
  });

  await recordAuditLog({
    userId: actor.id,
    action: 'USER_ROLE_CHANGED',
    entityType: 'User',
    entityId: id,
    metadata: { fromRole: target.role, toRole: role },
  });

  return updated;
}

export async function updateUserStatus(id: string, status: UserStatus, actorId: string) {
  if (id === actorId && status !== 'ACTIVE') {
    throw new ForbiddenError('You cannot deactivate or suspend your own active account');
  }

  await getUserById(id);
  const updated = await prisma.user.update({
    where: { id },
    data: { status },
    select: userSafeSelect,
  });

  if (status !== 'ACTIVE') {
    await prisma.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await recordAuditLog({
    userId: actorId,
    action: 'USER_STATUS_CHANGED',
    entityType: 'User',
    entityId: id,
    metadata: { status },
  });

  return updated;
}
