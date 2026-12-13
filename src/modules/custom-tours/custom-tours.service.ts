import { CustomTourStatus, Prisma } from '@prisma/client';
import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { BadRequestError, NotFoundError } from '@/shared/errors/AppError';
import { getSkipTake } from '@/shared/utils/pagination';
import { generateReference } from '@/shared/utils/reference';
import { findOrCreateCustomer } from '@/modules/customers/customers.service';
import { recordAuditLog } from '@/modules/audit/audit.service';
import {
  createAdminNotification,
  queueEmailNotification,
} from '@/modules/notifications/notification.service';

export async function submitPublicCustomTour(input: {
  arrivalDate: string;
  departureDate: string;
  numberOfDays?: number;
  adults: number;
  children: number;
  pickupHub?: string | null;
  destinations: string[];
  interests: string[];
  vehiclePreference?: string | null;
  accommodationPreference?: string | null;
  budgetRange?: string | null;
  travelPace?: string | null;
  specialRequests?: string | null;
  customer: {
    fullName: string;
    email: string;
    phone: string;
    whatsapp?: string | null;
    country?: string | null;
  };
}) {
  const arrival = new Date(`${input.arrivalDate}T00:00:00.000Z`);
  const departure = new Date(`${input.departureDate}T00:00:00.000Z`);
  if (departure < arrival) {
    throw new BadRequestError('Departure date must be on or after arrival date');
  }

  const computedDays =
    input.numberOfDays ||
    Math.max(1, Math.round((departure.getTime() - arrival.getTime()) / (1000 * 60 * 60 * 24)) + 1);

  const reference = generateReference('CR');

  const created = await prisma.$transaction(async (tx) => {
    const customer = await findOrCreateCustomer(tx, input.customer);

    return tx.customTourRequest.create({
      data: {
        reference,
        customerId: customer.id,
        arrivalDate: arrival,
        departureDate: departure,
        numberOfDays: computedDays,
        adults: input.adults,
        children: input.children,
        pickupHub: input.pickupHub || null,
        vehiclePreference: input.vehiclePreference || null,
        accommodationPreference: input.accommodationPreference || null,
        budgetRange: input.budgetRange || null,
        travelPace: input.travelPace || null,
        specialRequests: input.specialRequests || null,
        status: 'NEW',
        destinations: {
          create: input.destinations.map((destinationName, idx) => ({
            destinationName,
            sortOrder: idx,
          })),
        },
        interests: {
          create: input.interests.map((interest) => ({ interest })),
        },
      },
      select: {
        id: true,
        reference: true,
        arrivalDate: true,
        departureDate: true,
        numberOfDays: true,
        status: true,
        createdAt: true,
        destinations: { orderBy: { sortOrder: 'asc' } },
        interests: true,
      },
    });
  });

  await Promise.all([
    queueEmailNotification({
      template: 'CUSTOM_TOUR_RECEIVED',
      recipient: input.customer.email,
      variables: {
        reference: created.reference,
        customerName: input.customer.fullName,
      },
    }),
    queueEmailNotification({
      template: 'BOOKING_INQUIRY_ADMIN',
      recipient: env.ADMIN_NOTIFICATION_EMAIL,
      variables: {
        reference: created.reference,
        customerName: input.customer.fullName,
        serviceType: 'CUSTOM_TOUR',
      },
    }),
    createAdminNotification({
      type: 'NEW_CUSTOM_TOUR_REQUEST',
      title: `Custom Tour Request ${created.reference}`,
      message: `${input.customer.fullName} requested ${input.destinations.join(' → ')}`,
      entityRef: created.reference,
    }),
  ]);

  return created;
}

export async function listCustomToursAdmin(query: {
  page: number;
  limit: number;
  search?: string;
  status?: CustomTourStatus;
}) {
  const where: Prisma.CustomTourRequestWhereInput = {
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { reference: { contains: query.search, mode: 'insensitive' } },
            { customer: { fullName: { contains: query.search, mode: 'insensitive' } } },
            { customer: { email: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.customTourRequest.findMany({
      where,
      include: {
        customer: true,
        destinations: { orderBy: { sortOrder: 'asc' } },
        interests: true,
      },
      orderBy: { createdAt: 'desc' },
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.customTourRequest.count({ where }),
  ]);

  return { items, total };
}

export async function getCustomTourByIdAdmin(id: string) {
  const reqItem = await prisma.customTourRequest.findFirst({
    where: { id, deletedAt: null },
    include: {
      customer: true,
      destinations: { orderBy: { sortOrder: 'asc' } },
      interests: true,
      notes: {
        orderBy: { createdAt: 'desc' },
        include: { author: { select: { id: true, fullName: true, role: true } } },
      },
      quotations: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!reqItem) throw new NotFoundError('Custom tour request not found');
  return reqItem;
}

export async function updateCustomTourAdmin(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getCustomTourByIdAdmin(id);
  const updated = await prisma.customTourRequest.update({
    where: { id },
    data: data as Prisma.CustomTourRequestUpdateInput,
  });
  await recordAuditLog({
    userId: actorId,
    action: 'CUSTOM_TOUR_UPDATED',
    entityType: 'CustomTourRequest',
    entityId: id,
  });
  return updated;
}

export async function updateCustomTourStatus(
  id: string,
  status: CustomTourStatus,
  actorId: string
) {
  await getCustomTourByIdAdmin(id);
  const updated = await prisma.customTourRequest.update({
    where: { id },
    data: { status },
  });
  await recordAuditLog({
    userId: actorId,
    action: 'CUSTOM_TOUR_STATUS_CHANGED',
    entityType: 'CustomTourRequest',
    entityId: id,
    metadata: { status },
  });
  return updated;
}

export async function addCustomTourNote(id: string, note: string, actorId: string) {
  await getCustomTourByIdAdmin(id);
  return prisma.customTourNote.create({
    data: {
      customTourRequestId: id,
      authorId: actorId,
      note,
    },
    include: { author: { select: { id: true, fullName: true, role: true } } },
  });
}
