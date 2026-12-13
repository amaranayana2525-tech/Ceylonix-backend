import { BookingStatus, Prisma, QuotationStatus } from '@prisma/client';
import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { recordAuditLog } from '@/modules/audit/audit.service';
import {
  createAdminNotification,
  queueEmailNotification,
} from '@/modules/notifications/notification.service';
import { QUOTATION_STATUS_TRANSITIONS } from '@/shared/constants/permissions';
import { AppError } from '@/shared/errors/AppError';
import { generateSecureToken, sha256 } from '@/shared/utils/crypto';
import { getSkipTake } from '@/shared/utils/pagination';
import { calculateQuotationTotals } from '@/shared/utils/pricing';
import { generateReference } from '@/shared/utils/reference';
import { z } from 'zod';
import {
  createQuotationSchema,
  sendQuotationSchema,
  updateQuotationSchema,
} from './quotations.schema';

type CreateQuotationInput = z.infer<typeof createQuotationSchema>;
type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;
type SendQuotationInput = z.infer<typeof sendQuotationSchema>;

const PUBLIC_SAFE_OMIT = {
  internalNotes: true,
  internalCosts: true,
  publicAccessTokenHash: true,
  createdById: true,
} as const;

function sanitizeQuotationForPublic<
  T extends {
    internalNotes?: unknown;
    internalCosts?: unknown;
    publicAccessTokenHash?: unknown;
    createdById?: unknown;
  },
>(quotation: T): Omit<T, keyof typeof PUBLIC_SAFE_OMIT> {
  const {
    internalNotes: _internalNotes,
    internalCosts: _internalCosts,
    publicAccessTokenHash: _hash,
    createdById: _createdBy,
    ...publicPayload
  } = quotation;
  return publicPayload;
}

function parseDateValue(value?: string): Date | undefined {
  if (!value) return undefined;
  return new Date(value.includes('T') ? value : `${value}T00:00:00.000Z`);
}

export async function createQuotation(
  input: CreateQuotationInput,
  actorId?: string,
  ipAddress?: string
) {
  const customer = await prisma.customer.findUnique({
    where: { id: input.customerId },
  });
  if (!customer) {
    throw AppError.notFound('Customer not found');
  }

  if (input.bookingId) {
    const booking = await prisma.booking.findFirst({
      where: { id: input.bookingId, deletedAt: null },
    });
    if (!booking) throw AppError.notFound('Linked booking not found');
  }

  if (input.customTourRequestId) {
    const customReq = await prisma.customTourRequest.findFirst({
      where: { id: input.customTourRequestId, deletedAt: null },
    });
    if (!customReq) throw AppError.notFound('Linked custom tour request not found');
  }

  const totals = calculateQuotationTotals({
    items: input.items.map((item) => ({
      quantity: item.quantity,
      unitAmountMinor: item.unitAmountMinor,
    })),
    discountMinor: input.discountMinor,
    discountPercentBasisPoints: input.discountPercentBasisPoints,
    taxRateBasisPoints: input.taxRateBasisPoints,
    taxMinorOverride: input.taxMinorOverride,
    additionalChargesMinor: input.additionalChargesMinor ?? 0,
  });

  const quotationReference = generateReference('Q');

  const created = await prisma.$transaction(async (tx) => {
    const quotation = await tx.quotation.create({
      data: {
        quotationReference,
        customerId: input.customerId,
        bookingId: input.bookingId,
        customTourRequestId: input.customTourRequestId,
        createdById: actorId,
        title: input.title || `Quotation for ${customer.fullName}`,
        currency: input.currency,
        subtotalMinor: totals.subtotalMinor,
        discountMinor: totals.discountMinor,
        taxMinor: totals.taxMinor,
        additionalChargesMinor: totals.additionalChargesMinor,
        totalMinor: totals.totalMinor,
        taxRateBasisPoints: input.taxRateBasisPoints ?? 0,
        validUntil: parseDateValue(input.validUntil),
        status: 'DRAFT',
        customerNotes: input.customerNotes,
        paymentTerms: input.paymentTerms,
        internalNotes: input.internalNotes,
        internalCosts: input.internalCosts as Prisma.InputJsonValue | undefined,
        items: {
          create: input.items.map((item, idx) => ({
            itemType: item.itemType,
            description: item.description,
            quantity: item.quantity,
            unitAmountMinor: item.unitAmountMinor,
            totalMinor: totals.itemTotalsMinor[idx],
            sortOrder: idx,
          })),
        },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: 'DRAFT',
            reason: 'Quotation drafted',
            changedBy: actorId,
          },
        },
      },
      include: {
        customer: {
          select: { id: true, fullName: true, email: true, phone: true, country: true },
        },
        items: { orderBy: { sortOrder: 'asc' } },
        statusHistory: { orderBy: { createdAt: 'desc' } },
      },
    });

    return quotation;
  });

  await recordAuditLog({
    userId: actorId,
    action: 'QUOTATION_CREATE',
    entityType: 'Quotation',
    entityId: created.id,
    metadata: {
      quotationReference: created.quotationReference,
      totalMinor: created.totalMinor,
      currency: created.currency,
    },
    ipAddress,
  });

  return created;
}

export async function listQuotationsAdmin(query: {
  page: number;
  limit: number;
  search?: string;
  status?: QuotationStatus;
  customerId?: string;
}) {
  const { skip, take } = getSkipTake(query.page, query.limit);

  const where: Prisma.QuotationWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
    ...(query.search
      ? {
          OR: [
            { quotationReference: { contains: query.search, mode: 'insensitive' } },
            { title: { contains: query.search, mode: 'insensitive' } },
            { customer: { fullName: { contains: query.search, mode: 'insensitive' } } },
            { customer: { email: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.quotation.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        customer: {
          select: { id: true, fullName: true, email: true, phone: true, country: true },
        },
        booking: {
          select: { id: true, bookingReference: true, serviceType: true, travelDate: true },
        },
        customTourRequest: {
          select: { id: true, reference: true, arrivalDate: true, numberOfDays: true },
        },
        _count: { select: { items: true } },
      },
    }),
    prisma.quotation.count({ where }),
  ]);

  return { items, total };
}

export async function getQuotationByIdAdmin(id: string) {
  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: {
      customer: true,
      booking: {
        select: {
          id: true,
          bookingReference: true,
          serviceType: true,
          status: true,
          travelDate: true,
          pickupLocation: true,
          dropoffLocation: true,
        },
      },
      customTourRequest: {
        select: {
          id: true,
          reference: true,
          status: true,
          arrivalDate: true,
          departureDate: true,
          numberOfDays: true,
        },
      },
      createdBy: { select: { id: true, fullName: true, email: true } },
      items: { orderBy: { sortOrder: 'asc' } },
      statusHistory: { orderBy: { createdAt: 'desc' } },
    },
  });

  if (!quotation) {
    throw AppError.notFound('Quotation not found');
  }

  return quotation;
}

export async function updateQuotationAdmin(
  id: string,
  input: UpdateQuotationInput,
  actorId?: string,
  ipAddress?: string
) {
  const existing = await prisma.quotation.findUnique({
    where: { id },
    include: { items: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!existing) {
    throw AppError.notFound('Quotation not found');
  }

  if (existing.status === 'ACCEPTED' || existing.status === 'REJECTED') {
    throw new AppError(
      409,
      'QUOTATION_LOCKED',
      `Cannot modify a quotation that is already ${existing.status}`
    );
  }

  const effectiveItems =
    input.items ??
    existing.items.map((item) => ({
      itemType: item.itemType,
      description: item.description,
      quantity: item.quantity,
      unitAmountMinor: item.unitAmountMinor,
    }));

  const totals = calculateQuotationTotals({
    items: effectiveItems.map((i) => ({
      quantity: i.quantity,
      unitAmountMinor: i.unitAmountMinor,
    })),
    discountMinor:
      input.discountMinor !== undefined
        ? input.discountMinor
        : input.discountPercentBasisPoints !== undefined
          ? undefined
          : existing.discountMinor,
    discountPercentBasisPoints: input.discountPercentBasisPoints,
    taxRateBasisPoints:
      input.taxRateBasisPoints !== undefined
        ? input.taxRateBasisPoints
        : existing.taxRateBasisPoints,
    taxMinorOverride: input.taxMinorOverride,
    additionalChargesMinor:
      input.additionalChargesMinor !== undefined
        ? input.additionalChargesMinor
        : existing.additionalChargesMinor,
  });

  const updated = await prisma.$transaction(async (tx) => {
    if (input.items) {
      await tx.quotationItem.deleteMany({ where: { quotationId: id } });
    }

    return tx.quotation.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.validUntil !== undefined
          ? { validUntil: parseDateValue(input.validUntil) }
          : {}),
        ...(input.customerNotes !== undefined
          ? { customerNotes: input.customerNotes }
          : {}),
        ...(input.paymentTerms !== undefined
          ? { paymentTerms: input.paymentTerms }
          : {}),
        ...(input.internalNotes !== undefined
          ? { internalNotes: input.internalNotes }
          : {}),
        ...(input.internalCosts !== undefined
          ? { internalCosts: input.internalCosts as Prisma.InputJsonValue }
          : {}),
        subtotalMinor: totals.subtotalMinor,
        discountMinor: totals.discountMinor,
        taxMinor: totals.taxMinor,
        additionalChargesMinor: totals.additionalChargesMinor,
        totalMinor: totals.totalMinor,
        taxRateBasisPoints:
          input.taxRateBasisPoints ?? existing.taxRateBasisPoints,
        ...(input.items
          ? {
              items: {
                create: input.items.map((item, idx) => ({
                  itemType: item.itemType,
                  description: item.description,
                  quantity: item.quantity,
                  unitAmountMinor: item.unitAmountMinor,
                  totalMinor: totals.itemTotalsMinor[idx],
                  sortOrder: idx,
                })),
              },
            }
          : {}),
      },
      include: {
        customer: {
          select: { id: true, fullName: true, email: true, phone: true, country: true },
        },
        items: { orderBy: { sortOrder: 'asc' } },
        statusHistory: { orderBy: { createdAt: 'desc' } },
      },
    });
  });

  await recordAuditLog({
    userId: actorId,
    action: 'QUOTATION_UPDATE',
    entityType: 'Quotation',
    entityId: id,
    metadata: { totalMinor: updated.totalMinor },
    ipAddress,
  });

  return updated;
}

export async function sendQuotationAdmin(
  id: string,
  input: SendQuotationInput,
  actorId?: string,
  ipAddress?: string
) {
  const existing = await prisma.quotation.findUnique({
    where: { id },
    include: {
      customer: true,
      items: true,
      booking: true,
      customTourRequest: true,
    },
  });

  if (!existing) {
    throw AppError.notFound('Quotation not found');
  }

  if (existing.items.length === 0) {
    throw AppError.badRequest('Quotation cannot be sent without at least one line item');
  }

  const canSend =
    existing.status === 'SENT' ||
    existing.status === 'VIEWED' ||
    QUOTATION_STATUS_TRANSITIONS[existing.status]?.includes('SENT');

  if (!canSend) {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot send quotation from status ${existing.status}`
    );
  }

  const rawToken = generateSecureToken(32);
  const tokenHash = sha256(rawToken);
  const validUntilDate = input.validUntil
    ? parseDateValue(input.validUntil)!
    : existing.validUntil || new Date(Date.now() + input.expiryDays * 24 * 60 * 60 * 1000);

  const tokenExpiresAt = new Date(
    Math.max(validUntilDate.getTime(), Date.now() + 24 * 60 * 60 * 1000)
  );

  const updated = await prisma.$transaction(async (tx) => {
    const q = await tx.quotation.update({
      where: { id },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        validUntil: validUntilDate,
        publicAccessTokenHash: tokenHash,
        publicTokenExpiresAt: tokenExpiresAt,
        statusHistory: {
          create: {
            fromStatus: existing.status,
            toStatus: 'SENT',
            reason: input.message || 'Quotation sent to customer',
            changedBy: actorId,
          },
        },
      },
      include: {
        customer: {
          select: { id: true, fullName: true, email: true, phone: true, country: true },
        },
        items: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (
      existing.bookingId &&
      existing.booking &&
      (existing.booking.status === 'NEW_INQUIRY' ||
        existing.booking.status === 'REVIEWING')
    ) {
      await tx.booking.update({
        where: { id: existing.bookingId },
        data: {
          status: 'QUOTATION_SENT',
          statusHistory: {
            create: {
              fromStatus: existing.booking.status,
              toStatus: 'QUOTATION_SENT',
              reason: `Quotation ${existing.quotationReference} sent`,
              changedBy: actorId,
            },
          },
        },
      });
    }

    if (
      existing.customTourRequestId &&
      existing.customTourRequest &&
      (existing.customTourRequest.status === 'NEW' ||
        existing.customTourRequest.status === 'REVIEWING' ||
        existing.customTourRequest.status === 'PLANNING')
    ) {
      await tx.customTourRequest.update({
        where: { id: existing.customTourRequestId },
        data: { status: 'QUOTATION_SENT' },
      });
    }

    return q;
  });

  const shareUrl = `${env.PUBLIC_PORTAL_URL.replace(/\/$/, '')}/quotations/${rawToken}`;

  await queueEmailNotification({
    template: 'QUOTATION_SENT',
    recipient: existing.customer.email,
    variables: {
      customerName: existing.customer.fullName,
      reference: existing.quotationReference,
      amount: `${existing.currency} ${(existing.totalMinor / 100).toFixed(2)}`,
      publicUrl: shareUrl,
      validUntil: validUntilDate.toISOString().slice(0, 10),
    },
  });

  await recordAuditLog({
    userId: actorId,
    action: 'QUOTATION_SEND',
    entityType: 'Quotation',
    entityId: id,
    metadata: { quotationReference: existing.quotationReference, recipient: existing.customer.email },
    ipAddress,
  });

  return {
    quotation: updated,
    shareUrl,
    publicToken: rawToken,
    expiresAt: tokenExpiresAt,
  };
}

export async function getPublicQuotationByToken(rawToken: string) {
  const tokenHash = sha256(rawToken);
  const quotation = await prisma.quotation.findUnique({
    where: { publicAccessTokenHash: tokenHash },
    include: {
      customer: {
        select: { fullName: true, country: true },
      },
      booking: {
        select: {
          bookingReference: true,
          serviceType: true,
          travelDate: true,
          endDate: true,
          pickupLocation: true,
          dropoffLocation: true,
        },
      },
      customTourRequest: {
        select: {
          reference: true,
          arrivalDate: true,
          departureDate: true,
          numberOfDays: true,
          adults: true,
          children: true,
        },
      },
      items: { orderBy: { sortOrder: 'asc' } },
    },
  });

  if (!quotation) {
    throw AppError.notFound('Quotation link is invalid or unavailable');
  }

  const now = new Date();
  const isTokenExpired =
    quotation.publicTokenExpiresAt && quotation.publicTokenExpiresAt < now;

  if (isTokenExpired || quotation.status === 'EXPIRED') {
    if (quotation.status === 'SENT' || quotation.status === 'VIEWED') {
      await prisma.quotation.update({
        where: { id: quotation.id },
        data: {
          status: 'EXPIRED',
          statusHistory: {
            create: {
              fromStatus: quotation.status,
              toStatus: 'EXPIRED',
              reason: 'Quotation validity expired',
              changedBy: 'SYSTEM',
            },
          },
        },
      });
    }
    throw new AppError(410, 'QUOTATION_EXPIRED', 'This quotation link has expired');
  }

  if (quotation.status === 'SENT') {
    const updated = await prisma.quotation.update({
      where: { id: quotation.id },
      data: {
        status: 'VIEWED',
        viewedAt: now,
        statusHistory: {
          create: {
            fromStatus: 'SENT',
            toStatus: 'VIEWED',
            reason: 'Viewed by customer via secure link',
            changedBy: 'CUSTOMER',
          },
        },
      },
      include: {
        customer: { select: { fullName: true, country: true } },
        booking: {
          select: {
            bookingReference: true,
            serviceType: true,
            travelDate: true,
            endDate: true,
            pickupLocation: true,
            dropoffLocation: true,
          },
        },
        customTourRequest: {
          select: {
            reference: true,
            arrivalDate: true,
            departureDate: true,
            numberOfDays: true,
            adults: true,
            children: true,
          },
        },
        items: { orderBy: { sortOrder: 'asc' } },
      },
    });
    return sanitizeQuotationForPublic(updated);
  }

  return sanitizeQuotationForPublic(quotation);
}

export async function respondToPublicQuotation(
  rawToken: string,
  action: 'ACCEPT' | 'REJECT',
  reason?: string
) {
  const tokenHash = sha256(rawToken);
  const quotation = await prisma.quotation.findUnique({
    where: { publicAccessTokenHash: tokenHash },
    include: {
      customer: true,
      booking: true,
      customTourRequest: true,
      items: { orderBy: { sortOrder: 'asc' } },
    },
  });

  if (!quotation) {
    throw AppError.notFound('Quotation link is invalid or unavailable');
  }

  if (
    quotation.status === 'EXPIRED' ||
    (quotation.publicTokenExpiresAt && quotation.publicTokenExpiresAt < new Date())
  ) {
    throw new AppError(410, 'QUOTATION_EXPIRED', 'This quotation has expired');
  }

  if (quotation.status === 'ACCEPTED' || quotation.status === 'REJECTED') {
    throw new AppError(
      409,
      'QUOTATION_ALREADY_RESPONDED',
      `Quotation has already been ${quotation.status.toLowerCase()}`
    );
  }

  const nextStatus: QuotationStatus = action === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';

  const updated = await prisma.$transaction(async (tx) => {
    const q = await tx.quotation.update({
      where: { id: quotation.id },
      data: {
        status: nextStatus,
        respondedAt: new Date(),
        statusHistory: {
          create: {
            fromStatus: quotation.status,
            toStatus: nextStatus,
            reason: reason || `Customer chose to ${action.toLowerCase()} quotation`,
            changedBy: 'CUSTOMER',
          },
        },
      },
      include: {
        customer: { select: { fullName: true, country: true } },
        items: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (
      action === 'ACCEPT' &&
      quotation.bookingId &&
      quotation.booking &&
      quotation.booking.status !== 'CONFIRMED' &&
      quotation.booking.status !== 'COMPLETED' &&
      quotation.booking.status !== 'CANCELLED'
    ) {
      const nextBookingStatus: BookingStatus = 'CONFIRMED';
      await tx.booking.update({
        where: { id: quotation.bookingId },
        data: {
          status: nextBookingStatus,
          statusHistory: {
            create: {
              fromStatus: quotation.booking.status,
              toStatus: nextBookingStatus,
              reason: `Customer accepted quotation ${quotation.quotationReference}`,
              changedBy: 'CUSTOMER',
            },
          },
        },
      });
    }

    if (action === 'ACCEPT' && quotation.customTourRequestId) {
      await tx.customTourRequest.update({
        where: { id: quotation.customTourRequestId },
        data: { status: 'ACCEPTED' },
      });
    }

    return q;
  });

  await createAdminNotification({
    type: `QUOTATION_${nextStatus}`,
    title: `Quotation ${nextStatus.toLowerCase()}: ${quotation.quotationReference}`,
    message: `${quotation.customer.fullName} ${nextStatus.toLowerCase()} quotation ${quotation.quotationReference}${reason ? ` — "${reason}"` : ''}.`,
    entityRef: quotation.quotationReference,
  });

  await queueEmailNotification({
    template: 'QUOTATION_SENT',
    recipient: quotation.customer.email,
    variables: {
      customerName: quotation.customer.fullName,
      reference: quotation.quotationReference,
      amount: `${quotation.currency} ${(quotation.totalMinor / 100).toFixed(2)}`,
      status: nextStatus,
    },
  });

  return sanitizeQuotationForPublic(updated);
}
