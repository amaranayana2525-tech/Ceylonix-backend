import { BookingStatus, Prisma, ServiceType } from '@prisma/client';
import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/errors/AppError';
import { BOOKING_STATUS_TRANSITIONS } from '@/shared/constants/permissions';
import { getSkipTake } from '@/shared/utils/pagination';
import { generateReference } from '@/shared/utils/reference';
import { findOrCreateCustomer } from '@/modules/customers/customers.service';
import { recordAuditLog } from '@/modules/audit/audit.service';
import {
  createAdminNotification,
  queueEmailNotification,
} from '@/modules/notifications/notification.service';

export async function submitPublicBooking(
  input: {
    idempotencyKey?: string;
    serviceType: ServiceType;
    tourId?: string | null;
    packageId?: string | null;
    transferRouteId?: string | null;
    preferredVehicleId?: string | null;
    travelDate: string;
    endDate?: string | null;
    pickupTime?: string | null;
    pickupLocation: string;
    dropoffLocation?: string | null;
    adultCount: number;
    childCount: number;
    luggageCount: number;
    flightNumber?: string | null;
    currency: 'USD' | 'LKR';
    customerNotes?: string | null;
    customer: {
      fullName: string;
      email: string;
      phone: string;
      whatsapp?: string | null;
      country?: string | null;
    };
  },
  headerIdempotencyKey?: string
) {
  const idempotencyKey = headerIdempotencyKey || input.idempotencyKey;

  if (idempotencyKey) {
    const existing = await prisma.booking.findUnique({
      where: { idempotencyKey },
      select: {
        id: true,
        bookingReference: true,
        serviceType: true,
        status: true,
        travelDate: true,
        currency: true,
        createdAt: true,
      },
    });
    if (existing) {
      return { booking: existing, deduplicated: true };
    }
  }

  // Capture immutable snapshot of selected catalog product (never trusting client totals)
  let pricingSnapshot: Record<string, unknown> = {
    serviceType: input.serviceType,
    currency: input.currency,
    pricingMode: 'CUSTOM_QUOTE_ONLY',
  };

  if (input.tourId) {
    const tour = await prisma.tour.findFirst({
      where: { id: input.tourId, published: true, deletedAt: null },
      select: {
        id: true,
        title: true,
        slug: true,
        pricingType: true,
        currency: true,
        basePriceMinor: true,
      },
    });
    if (!tour) throw new BadRequestError('Selected day tour is not available');
    pricingSnapshot = { ...pricingSnapshot, tour };
  }

  if (input.packageId) {
    const pkg = await prisma.tourPackage.findFirst({
      where: { id: input.packageId, published: true, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        durationDays: true,
        pricingType: true,
        currency: true,
        basePriceMinor: true,
      },
    });
    if (!pkg) throw new BadRequestError('Selected tour package is not available');
    pricingSnapshot = { ...pricingSnapshot, tourPackage: pkg };
  }

  if (input.transferRouteId) {
    const route = await prisma.transferRoute.findFirst({
      where: { id: input.transferRouteId, published: true, deletedAt: null },
      select: {
        id: true,
        title: true,
        slug: true,
        pricingType: true,
        pricing: true,
      },
    });
    if (!route) throw new BadRequestError('Selected airport transfer route is not available');
    pricingSnapshot = { ...pricingSnapshot, transferRoute: route };
  }

  const passengerCount = input.adultCount + input.childCount;
  const bookingReference = generateReference('CD');

  const booking = await prisma.$transaction(async (tx) => {
    const customer = await findOrCreateCustomer(tx, input.customer);

    const created = await tx.booking.create({
      data: {
        bookingReference,
        idempotencyKey: idempotencyKey || null,
        customerId: customer.id,
        serviceType: input.serviceType,
        tourId: input.tourId || null,
        packageId: input.packageId || null,
        transferRouteId: input.transferRouteId || null,
        preferredVehicleId: input.preferredVehicleId || null,
        travelDate: new Date(`${input.travelDate}T00:00:00.000Z`),
        endDate: input.endDate ? new Date(`${input.endDate}T00:00:00.000Z`) : null,
        pickupTime: input.pickupTime || null,
        pickupLocation: input.pickupLocation,
        dropoffLocation: input.dropoffLocation || null,
        adultCount: input.adultCount,
        childCount: input.childCount,
        passengerCount,
        luggageCount: input.luggageCount,
        flightNumber: input.flightNumber || null,
        customerNotes: input.customerNotes || null,
        status: 'NEW_INQUIRY',
        currency: input.currency,
        pricingSnapshot: pricingSnapshot as Prisma.InputJsonValue,
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: 'NEW_INQUIRY',
            reason: 'Submitted via public booking portal',
            changedBy: 'PUBLIC_PORTAL',
          },
        },
      },
      select: {
        id: true,
        bookingReference: true,
        serviceType: true,
        status: true,
        travelDate: true,
        currency: true,
        createdAt: true,
      },
    });

    return created;
  });

  // Non-blocking notifications (never fail a saved booking if email is unconfigured)
  await Promise.all([
    queueEmailNotification({
      template: 'BOOKING_INQUIRY_CUSTOMER',
      recipient: input.customer.email,
      variables: {
        reference: booking.bookingReference,
        customerName: input.customer.fullName,
        serviceType: input.serviceType,
        travelDate: input.travelDate,
        pickupLocation: input.pickupLocation,
      },
    }),
    queueEmailNotification({
      template: 'BOOKING_INQUIRY_ADMIN',
      recipient: env.ADMIN_NOTIFICATION_EMAIL,
      variables: {
        reference: booking.bookingReference,
        customerName: input.customer.fullName,
        customerEmail: input.customer.email,
        customerPhone: input.customer.phone,
        serviceType: input.serviceType,
        travelDate: input.travelDate,
        pickupLocation: input.pickupLocation,
      },
    }),
    createAdminNotification({
      type: 'NEW_BOOKING_INQUIRY',
      title: `New Inquiry ${booking.bookingReference}`,
      message: `${input.customer.fullName} requested ${input.serviceType} for ${input.travelDate}`,
      entityRef: booking.bookingReference,
    }),
  ]);

  return { booking, deduplicated: false };
}

export async function listBookingsAdmin(query: {
  page: number;
  limit: number;
  search?: string;
  status?: BookingStatus;
  serviceType?: ServiceType;
  from?: string;
  to?: string;
}) {
  const where: Prisma.BookingWhereInput = {
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.serviceType ? { serviceType: query.serviceType } : {}),
    ...(query.from || query.to
      ? {
          travelDate: {
            ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
            ...(query.to ? { lte: new Date(`${query.to}T00:00:00.000Z`) } : {}),
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { bookingReference: { contains: query.search, mode: 'insensitive' } },
            { pickupLocation: { contains: query.search, mode: 'insensitive' } },
            { customer: { fullName: { contains: query.search, mode: 'insensitive' } } },
            { customer: { email: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: {
        customer: true,
        tour: { select: { id: true, title: true, slug: true } },
        tourPackage: { select: { id: true, name: true, slug: true } },
        transferRoute: { select: { id: true, title: true, slug: true } },
        vehicleAssignment: {
          orderBy: { assignedAt: 'desc' },
          take: 1,
          include: { vehicle: true },
        },
        driverAssignment: {
          orderBy: { assignedAt: 'desc' },
          take: 1,
          include: { driver: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.booking.count({ where }),
  ]);

  return { items, total };
}

export async function getBookingByIdAdmin(id: string) {
  const booking = await prisma.booking.findFirst({
    where: { id, deletedAt: null },
    include: {
      customer: true,
      tour: true,
      tourPackage: true,
      transferRoute: true,
      preferredVehicle: { include: { category: true } },
      statusHistory: { orderBy: { createdAt: 'desc' } },
      notes: {
        orderBy: { createdAt: 'desc' },
        include: { author: { select: { id: true, fullName: true, role: true } } },
      },
      vehicleAssignment: {
        orderBy: { assignedAt: 'desc' },
        include: { vehicle: { include: { category: true } } },
      },
      driverAssignment: {
        orderBy: { assignedAt: 'desc' },
        include: { driver: true },
      },
      quotations: { orderBy: { createdAt: 'desc' } },
    },
  });

  if (!booking) throw new NotFoundError('Booking not found');
  return booking;
}

export async function updateBookingAdmin(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getBookingByIdAdmin(id);

  const updatePayload: Prisma.BookingUpdateInput = {};
  if (typeof data.travelDate === 'string') {
    updatePayload.travelDate = new Date(`${data.travelDate}T00:00:00.000Z`);
  }
  if (data.endDate !== undefined) {
    updatePayload.endDate = data.endDate ? new Date(`${data.endDate}T00:00:00.000Z`) : null;
  }
  if (data.pickupTime !== undefined) updatePayload.pickupTime = data.pickupTime as string | null;
  if (data.pickupLocation !== undefined) updatePayload.pickupLocation = String(data.pickupLocation);
  if (data.dropoffLocation !== undefined) {
    updatePayload.dropoffLocation = data.dropoffLocation as string | null;
  }
  if (data.adultCount !== undefined) updatePayload.adultCount = Number(data.adultCount);
  if (data.childCount !== undefined) updatePayload.childCount = Number(data.childCount);
  if (data.adultCount !== undefined || data.childCount !== undefined) {
    const existing = await prisma.booking.findUniqueOrThrow({ where: { id } });
    updatePayload.passengerCount =
      (data.adultCount !== undefined ? Number(data.adultCount) : existing.adultCount) +
      (data.childCount !== undefined ? Number(data.childCount) : existing.childCount);
  }
  if (data.luggageCount !== undefined) updatePayload.luggageCount = Number(data.luggageCount);
  if (data.flightNumber !== undefined) updatePayload.flightNumber = data.flightNumber as string | null;
  if (data.adminNotes !== undefined) updatePayload.adminNotes = data.adminNotes as string | null;

  const updated = await prisma.booking.update({
    where: { id },
    data: updatePayload,
  });

  await recordAuditLog({
    userId: actorId,
    action: 'BOOKING_UPDATED',
    entityType: 'Booking',
    entityId: id,
  });

  return updated;
}

export async function transitionBookingStatus(
  id: string,
  nextStatus: BookingStatus,
  reason: string | undefined,
  actorId: string
) {
  const existing = await prisma.booking.findFirst({
    where: { id, deletedAt: null },
    include: { customer: true },
  });
  if (!existing) throw new NotFoundError('Booking not found');

  if (existing.status === nextStatus) {
    return existing;
  }

  const allowed = BOOKING_STATUS_TRANSITIONS[existing.status] || [];
  if (!allowed.includes(nextStatus)) {
    throw new ConflictError(
      `Invalid booking status transition from ${existing.status} to ${nextStatus}`
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const b = await tx.booking.update({
      where: { id },
      data: { status: nextStatus },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: id,
        fromStatus: existing.status,
        toStatus: nextStatus,
        reason: reason || `Status transitioned to ${nextStatus}`,
        changedBy: actorId,
      },
    });

    return b;
  });

  await recordAuditLog({
    userId: actorId,
    action: 'BOOKING_STATUS_CHANGED',
    entityType: 'Booking',
    entityId: id,
    metadata: { fromStatus: existing.status, toStatus: nextStatus, reason },
  });

  if (nextStatus === 'CONFIRMED') {
    await queueEmailNotification({
      template: 'BOOKING_CONFIRMED',
      recipient: existing.customer.email,
      variables: {
        reference: existing.bookingReference,
        customerName: existing.customer.fullName,
      },
    });
  } else if (nextStatus === 'CANCELLED') {
    await queueEmailNotification({
      template: 'BOOKING_CANCELLED',
      recipient: existing.customer.email,
      variables: {
        reference: existing.bookingReference,
        customerName: existing.customer.fullName,
      },
    });
  }

  return updated;
}

export async function addBookingNote(id: string, note: string, actorId: string) {
  await getBookingByIdAdmin(id);
  const created = await prisma.bookingNote.create({
    data: {
      bookingId: id,
      authorId: actorId,
      note,
    },
    include: { author: { select: { id: true, fullName: true, role: true } } },
  });

  await recordAuditLog({
    userId: actorId,
    action: 'BOOKING_NOTE_ADDED',
    entityType: 'Booking',
    entityId: id,
  });

  return created;
}

export async function assignResourcesToBooking(
  id: string,
  input: { vehicleId?: string; driverId?: string; notes?: string },
  actorId: string
) {
  await getBookingByIdAdmin(id);

  if (!input.vehicleId && !input.driverId) {
    throw new BadRequestError('Provide at least a vehicleId or driverId to assign');
  }

  const result = await prisma.$transaction(async (tx) => {
    let vehicleAssignment = null;
    let driverAssignment = null;

    if (input.vehicleId) {
      const vehicle = await tx.vehicle.findFirst({
        where: { id: input.vehicleId, deletedAt: null, active: true },
      });
      if (!vehicle) throw new NotFoundError('Active vehicle not found');
      vehicleAssignment = await tx.bookingVehicleAssignment.create({
        data: {
          bookingId: id,
          vehicleId: input.vehicleId,
          assignedBy: actorId,
          notes: input.notes,
        },
        include: { vehicle: true },
      });
    }

    if (input.driverId) {
      const driver = await tx.driver.findFirst({
        where: { id: input.driverId, deletedAt: null, active: true },
      });
      if (!driver) throw new NotFoundError('Active driver not found');
      driverAssignment = await tx.bookingDriverAssignment.create({
        data: {
          bookingId: id,
          driverId: input.driverId,
          assignedBy: actorId,
          notes: input.notes,
        },
        include: { driver: true },
      });
    }

    return { vehicleAssignment, driverAssignment };
  });

  await recordAuditLog({
    userId: actorId,
    action: 'BOOKING_RESOURCES_ASSIGNED',
    entityType: 'Booking',
    entityId: id,
    metadata: input,
  });

  return result;
}
