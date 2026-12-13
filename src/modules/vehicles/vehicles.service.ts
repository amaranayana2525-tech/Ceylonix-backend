import { Prisma, VehicleAvailability } from '@prisma/client';
import { prisma } from '@/config/database';
import { ConflictError, NotFoundError } from '@/shared/errors/AppError';
import { getSkipTake } from '@/shared/utils/pagination';
import { recordAuditLog } from '@/modules/audit/audit.service';

export async function listPublicVehicleCategories() {
  return prisma.vehicleCategory.findMany({
    where: { active: true },
    orderBy: { displayOrder: 'asc' },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      passengerCapacity: true,
      luggageCapacity: true,
      features: true,
      imageUrl: true,
      displayOrder: true,
    },
  });
}

export async function listVehiclesAdmin(query: {
  page: number;
  limit: number;
  search?: string;
  categoryId?: string;
  availabilityStatus?: VehicleAvailability;
  active?: boolean;
}) {
  const where: Prisma.VehicleWhereInput = {
    deletedAt: null,
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.availabilityStatus ? { availabilityStatus: query.availabilityStatus } : {}),
    ...(query.active !== undefined ? { active: query.active } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { make: { contains: query.search, mode: 'insensitive' } },
            { model: { contains: query.search, mode: 'insensitive' } },
            { registrationIdentifier: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.vehicle.findMany({
      where,
      include: { category: true },
      orderBy: { createdAt: 'desc' },
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.vehicle.count({ where }),
  ]);

  return { items, total };
}

export async function getVehicleByIdAdmin(id: string) {
  const vehicle = await prisma.vehicle.findFirst({
    where: { id, deletedAt: null },
    include: { category: true },
  });
  if (!vehicle) throw new NotFoundError('Vehicle not found');
  return vehicle;
}

export async function createVehicle(data: Record<string, unknown>, actorId: string) {
  const reg = String(data.registrationIdentifier).trim().toUpperCase();
  const existing = await prisma.vehicle.findUnique({
    where: { registrationIdentifier: reg },
  });
  if (existing && !existing.deletedAt) {
    throw new ConflictError(`Vehicle with registration ${reg} already exists`);
  }

  const created = await prisma.vehicle.create({
    data: {
      categoryId: String(data.categoryId),
      name: String(data.name),
      make: String(data.make),
      model: String(data.model),
      registrationIdentifier: reg,
      passengerCapacity: Number(data.passengerCapacity),
      luggageCapacity: Number(data.luggageCapacity),
      features: (data.features as string[]) || [],
      imageUrls: (data.imageUrls as string[]) || [],
      availabilityStatus: (data.availabilityStatus as VehicleAvailability) || 'AVAILABLE',
      active: Boolean(data.active ?? true),
    },
    include: { category: true },
  });

  await recordAuditLog({
    userId: actorId,
    action: 'VEHICLE_CREATED',
    entityType: 'Vehicle',
    entityId: created.id,
  });

  return created;
}

export async function updateVehicle(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getVehicleByIdAdmin(id);
  const updateData = { ...data };
  if (typeof updateData.registrationIdentifier === 'string') {
    updateData.registrationIdentifier = updateData.registrationIdentifier.trim().toUpperCase();
  }

  const updated = await prisma.vehicle.update({
    where: { id },
    data: updateData as Prisma.VehicleUpdateInput,
    include: { category: true },
  });

  await recordAuditLog({
    userId: actorId,
    action: 'VEHICLE_UPDATED',
    entityType: 'Vehicle',
    entityId: id,
  });

  return updated;
}

export async function deleteVehicle(id: string, actorId: string) {
  await getVehicleByIdAdmin(id);
  await prisma.vehicle.update({
    where: { id },
    data: { deletedAt: new Date(), active: false },
  });
  await recordAuditLog({
    userId: actorId,
    action: 'VEHICLE_DELETED',
    entityType: 'Vehicle',
    entityId: id,
  });
}
