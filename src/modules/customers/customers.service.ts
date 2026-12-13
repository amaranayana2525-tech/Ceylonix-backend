import { Prisma, PrismaClient } from '@prisma/client';
import { NotFoundError } from '@/shared/errors/AppError';
import { prisma } from '@/config/database';
import { getSkipTake } from '@/shared/utils/pagination';
import { normalizeEmail, normalizePhone } from '@/shared/utils/reference';
import { recordAuditLog } from '@/modules/audit/audit.service';

export type PrismaExecutor = PrismaClient | Prisma.TransactionClient;

/**
 * Resolves or creates a customer safely using exact normalized email matching.
 * Never merges distinct guests based on weak/partial phone or name matches.
 */
export async function findOrCreateCustomer(
  executor: PrismaExecutor,
  input: {
    fullName: string;
    email: string;
    country?: string | null;
    phone?: string | null;
    whatsapp?: string | null;
  }
) {
  const email = normalizeEmail(input.email);
  const existing = await executor.customer.findUnique({ where: { email } });

  if (existing && !existing.deletedAt) {
    return executor.customer.update({
      where: { id: existing.id },
      data: {
        fullName: existing.fullName || input.fullName.trim(),
        country: existing.country || input.country || null,
        phone: existing.phone || normalizePhone(input.phone),
        whatsapp: existing.whatsapp || normalizePhone(input.whatsapp || input.phone),
      },
    });
  }

  if (existing && existing.deletedAt) {
    return executor.customer.update({
      where: { id: existing.id },
      data: {
        deletedAt: null,
        fullName: input.fullName.trim(),
        country: input.country || null,
        phone: normalizePhone(input.phone),
        whatsapp: normalizePhone(input.whatsapp || input.phone),
      },
    });
  }

  return executor.customer.create({
    data: {
      fullName: input.fullName.trim(),
      email,
      country: input.country || null,
      phone: normalizePhone(input.phone),
      whatsapp: normalizePhone(input.whatsapp || input.phone),
    },
  });
}

export async function listCustomersAdmin(query: {
  page: number;
  limit: number;
  search?: string;
  vipTier?: string;
}) {
  const where: Prisma.CustomerWhereInput = {
    deletedAt: null,
    ...(query.vipTier ? { vipTier: query.vipTier } : {}),
    ...(query.search
      ? {
          OR: [
            { fullName: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
            { country: { contains: query.search, mode: 'insensitive' } },
            { phone: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.customer.findMany({
      where,
      include: {
        _count: { select: { bookings: true, quotations: true } },
      },
      orderBy: { createdAt: 'desc' },
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.customer.count({ where }),
  ]);

  return { items, total };
}

export async function getCustomerByIdAdmin(id: string) {
  const customer = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    include: {
      quotations: { orderBy: { createdAt: 'desc' }, take: 20 },
      customTourRequests: { orderBy: { createdAt: 'desc' }, take: 20 },
    },
  });
  if (!customer) throw new NotFoundError('Customer not found');
  return customer;
}

export async function updateCustomerAdmin(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getCustomerByIdAdmin(id);
  const updated = await prisma.customer.update({
    where: { id },
    data: data as Prisma.CustomerUpdateInput,
  });
  await recordAuditLog({
    userId: actorId,
    action: 'CUSTOMER_UPDATED',
    entityType: 'Customer',
    entityId: id,
  });
  return updated;
}

export async function getCustomerBookingsAdmin(customerId: string) {
  await getCustomerByIdAdmin(customerId);
  return prisma.booking.findMany({
    where: { customerId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    include: {
      tour: { select: { id: true, title: true, slug: true } },
      tourPackage: { select: { id: true, name: true, slug: true } },
      transferRoute: { select: { id: true, title: true, slug: true } },
    },
  });
}
