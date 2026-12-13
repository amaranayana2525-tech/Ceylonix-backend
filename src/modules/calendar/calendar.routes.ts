import { Router } from 'express';
import { BookingStatus, Prisma, ServiceType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/config/database';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendSuccess } from '@/shared/utils/response';

const calendarQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'from must be YYYY-MM-DD').optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'to must be YYYY-MM-DD').optional(),
  serviceType: z.nativeEnum(ServiceType).optional(),
  vehicleId: z.string().uuid().optional(),
  status: z.nativeEnum(BookingStatus).optional(),
});

export const adminCalendarRouter = Router();

adminCalendarRouter.use(authenticate);

adminCalendarRouter.get(
  '/',
  requirePermission('bookings:read'),
  validate({ query: calendarQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      from?: string;
      to?: string;
      serviceType?: ServiceType;
      vehicleId?: string;
      status?: BookingStatus;
    };

    const now = new Date();
    const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));

    const fromDate = query.from ? new Date(`${query.from}T00:00:00.000Z`) : defaultFrom;
    const toDate = query.to ? new Date(`${query.to}T23:59:59.999Z`) : defaultTo;

    const where: Prisma.BookingWhereInput = {
      deletedAt: null,
      travelDate: {
        gte: fromDate,
        lte: toDate,
      },
      ...(query.serviceType ? { serviceType: query.serviceType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.vehicleId
        ? {
            OR: [
              { preferredVehicleId: query.vehicleId },
              { vehicleAssignment: { some: { vehicleId: query.vehicleId } } },
            ],
          }
        : {}),
    };

    const [bookings, customTours] = await Promise.all([
      prisma.booking.findMany({
        where,
        orderBy: [{ travelDate: 'asc' }, { pickupTime: 'asc' }],
        include: {
          customer: { select: { id: true, fullName: true, phone: true, country: true } },
          tour: { select: { id: true, title: true } },
          tourPackage: { select: { id: true, name: true } },
          transferRoute: { select: { id: true, title: true } },
          vehicleAssignment: {
            include: {
              vehicle: {
                select: {
                  id: true,
                  name: true,
                  registrationIdentifier: true,
                  availabilityStatus: true,
                },
              },
            },
          },
          driverAssignment: {
            include: {
              driver: { select: { id: true, fullName: true, phone: true } },
            },
          },
        },
      }),
      prisma.customTourRequest.findMany({
        where: {
          deletedAt: null,
          arrivalDate: { gte: fromDate, lte: toDate },
        },
        orderBy: { arrivalDate: 'asc' },
        select: {
          id: true,
          reference: true,
          arrivalDate: true,
          departureDate: true,
          numberOfDays: true,
          status: true,
          customer: { select: { id: true, fullName: true, country: true } },
        },
      }),
    ]);

    return sendSuccess(res, {
      range: {
        from: fromDate.toISOString().slice(0, 10),
        to: toDate.toISOString().slice(0, 10),
      },
      bookings,
      customTours,
    });
  })
);
