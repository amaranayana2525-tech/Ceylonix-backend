import { Prisma } from '@prisma/client';
import { prisma } from '@/config/database';
import { ConflictError, NotFoundError } from '@/shared/errors/AppError';
import { getSkipTake } from '@/shared/utils/pagination';
import { slugify } from '@/shared/utils/reference';
import { recordAuditLog } from '@/modules/audit/audit.service';

const transferInclude = {
  vehicleCategories: {
    include: {
      vehicleCategory: true,
    },
  },
  pricing: true,
} satisfies Prisma.TransferRouteInclude;

export async function listTransferRoutes(
  query: {
    page: number;
    limit: number;
    search?: string;
    popular?: boolean;
    published?: boolean;
  },
  isPublic: boolean
) {
  const where: Prisma.TransferRouteWhereInput = {
    deletedAt: null,
    ...(isPublic ? { published: true } : query.published !== undefined ? { published: query.published } : {}),
    ...(query.popular !== undefined ? { popular: query.popular } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' } },
            { pickupLocation: { contains: query.search, mode: 'insensitive' } },
            { dropoffLocation: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.transferRoute.findMany({
      where,
      include: transferInclude,
      orderBy: [{ displayOrder: 'asc' }, { title: 'asc' }],
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.transferRoute.count({ where }),
  ]);

  return { items, total };
}

export async function getTransferRouteBySlugPublic(slug: string) {
  const route = await prisma.transferRoute.findFirst({
    where: { slug, published: true, deletedAt: null },
    include: transferInclude,
  });
  if (!route) throw new NotFoundError('Transfer route not found');
  return route;
}

export async function getTransferRouteByIdAdmin(id: string) {
  const route = await prisma.transferRoute.findFirst({
    where: { id, deletedAt: null },
    include: transferInclude,
  });
  if (!route) throw new NotFoundError('Transfer route not found');
  return route;
}

export async function createTransferRoute(data: Record<string, unknown>, actorId: string) {
  const title = String(data.title);
  const slug = slugify(String(data.slug || title));
  const existing = await prisma.transferRoute.findUnique({ where: { slug } });
  if (existing && !existing.deletedAt) {
    throw new ConflictError(`Transfer route slug "${slug}" already exists`);
  }

  const vehicleCategoryIds = (data.vehicleCategoryIds as string[]) || [];
  const pricing = (data.pricing as Array<Record<string, unknown>>) || [];

  const created = await prisma.transferRoute.create({
    data: {
      title,
      slug,
      pickupLocation: String(data.pickupLocation),
      dropoffLocation: String(data.dropoffLocation),
      routeDescription: String(data.routeDescription),
      highway: (data.highway as string | null | undefined) ?? null,
      distanceKm: (data.distanceKm as number | null | undefined) ?? null,
      estimatedDuration: (data.estimatedDuration as string | null | undefined) ?? null,
      coverImageUrl: (data.coverImageUrl as string | null | undefined) ?? null,
      pricingType:
        (data.pricingType as Prisma.TransferRouteCreateInput['pricingType']) || 'CUSTOM_QUOTE_ONLY',
      published: Boolean(data.published ?? false),
      popular: Boolean(data.popular ?? false),
      displayOrder: Number(data.displayOrder ?? 0),
      vehicleCategories: vehicleCategoryIds.length
        ? { create: vehicleCategoryIds.map((vehicleCategoryId) => ({ vehicleCategoryId })) }
        : undefined,
      pricing: pricing.length
        ? {
            create: pricing.map((p) => ({
              vehicleCategoryId: String(p.vehicleCategoryId),
              pricingType: (p.pricingType as 'FIXED_PRICE' | 'CUSTOM_QUOTE_ONLY') || 'CUSTOM_QUOTE_ONLY',
              currency: (p.currency as 'USD' | 'LKR') || 'USD',
              amountMinor: typeof p.amountMinor === 'number' ? p.amountMinor : null,
              notes: p.notes ? String(p.notes) : null,
            })),
          }
        : undefined,
    },
    include: transferInclude,
  });

  await recordAuditLog({
    userId: actorId,
    action: 'TRANSFER_ROUTE_CREATED',
    entityType: 'TransferRoute',
    entityId: created.id,
  });

  return created;
}

export async function updateTransferRoute(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getTransferRouteByIdAdmin(id);

  const vehicleCategoryIds = data.vehicleCategoryIds as string[] | undefined;
  const pricing = data.pricing as Array<Record<string, unknown>> | undefined;
  const scalar: Record<string, unknown> = { ...data };
  delete scalar.vehicleCategoryIds;
  delete scalar.pricing;

  const updated = await prisma.$transaction(async (tx) => {
    if (vehicleCategoryIds) {
      await tx.transferRouteVehicle.deleteMany({ where: { routeId: id } });
    }
    if (pricing) {
      await tx.transferPricing.deleteMany({ where: { routeId: id } });
    }

    return tx.transferRoute.update({
      where: { id },
      data: {
        ...(scalar as Prisma.TransferRouteUpdateInput),
        ...(vehicleCategoryIds
          ? {
              vehicleCategories: {
                create: vehicleCategoryIds.map((vehicleCategoryId) => ({ vehicleCategoryId })),
              },
            }
          : {}),
        ...(pricing
          ? {
              pricing: {
                create: pricing.map((p) => ({
                  vehicleCategoryId: String(p.vehicleCategoryId),
                  pricingType:
                    (p.pricingType as 'FIXED_PRICE' | 'CUSTOM_QUOTE_ONLY') || 'CUSTOM_QUOTE_ONLY',
                  currency: (p.currency as 'USD' | 'LKR') || 'USD',
                  amountMinor: typeof p.amountMinor === 'number' ? p.amountMinor : null,
                  notes: p.notes ? String(p.notes) : null,
                })),
              },
            }
          : {}),
      },
      include: transferInclude,
    });
  });

  await recordAuditLog({
    userId: actorId,
    action: 'TRANSFER_ROUTE_UPDATED',
    entityType: 'TransferRoute',
    entityId: id,
  });

  return updated;
}

export async function deleteTransferRoute(id: string, actorId: string) {
  await getTransferRouteByIdAdmin(id);
  await prisma.transferRoute.update({
    where: { id },
    data: { deletedAt: new Date(), published: false },
  });
  await recordAuditLog({
    userId: actorId,
    action: 'TRANSFER_ROUTE_DELETED',
    entityType: 'TransferRoute',
    entityId: id,
  });
}

export async function listPublicVehicleCategoriesForTransfers() {
  return prisma.vehicleCategory.findMany({
    where: { active: true },
    orderBy: { displayOrder: 'asc' },
  });
}
