import { BookingStatus, Currency, ServiceType } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const publicBookingSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  serviceType: z.nativeEnum(ServiceType),
  tourId: z.string().uuid().optional().nullable(),
  packageId: z.string().uuid().optional().nullable(),
  transferRouteId: z.string().uuid().optional().nullable(),
  preferredVehicleId: z.string().uuid().optional().nullable(),
  travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date'),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date')
    .optional()
    .nullable(),
  pickupTime: z.string().trim().max(40).optional().nullable(),
  pickupLocation: z.string().trim().min(2).max(200),
  dropoffLocation: z.string().trim().max(200).optional().nullable(),
  adultCount: z.number().int().min(1).max(60).default(1),
  childCount: z.number().int().min(0).max(40).default(0),
  luggageCount: z.number().int().min(0).max(80).default(0),
  flightNumber: z.string().trim().max(60).optional().nullable(),
  currency: z.nativeEnum(Currency).default('USD'),
  customerNotes: z.string().trim().max(2000).optional().nullable(),
  customer: z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    phone: z.string().trim().min(5).max(40),
    whatsapp: z.string().trim().max(40).optional().nullable(),
    country: z.string().trim().max(80).optional().nullable(),
  }),
});

export const adminBookingQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(BookingStatus).optional(),
  serviceType: z.nativeEnum(ServiceType).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const updateBookingSchema = z.object({
  travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  pickupTime: z.string().trim().max(40).nullable().optional(),
  pickupLocation: z.string().trim().min(2).max(200).optional(),
  dropoffLocation: z.string().trim().max(200).nullable().optional(),
  adultCount: z.number().int().min(1).optional(),
  childCount: z.number().int().min(0).optional(),
  luggageCount: z.number().int().min(0).optional(),
  flightNumber: z.string().trim().max(60).nullable().optional(),
  adminNotes: z.string().trim().max(2000).nullable().optional(),
});

export const updateBookingStatusSchema = z.object({
  status: z.nativeEnum(BookingStatus),
  reason: z.string().trim().max(500).optional(),
});

export const addBookingNoteSchema = z.object({
  note: z.string().trim().min(1).max(2000),
});

export const assignBookingResourcesSchema = z.object({
  vehicleId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  notes: z.string().trim().max(500).optional(),
});

export const bookingIdParamSchema = z.object({ id: z.string().uuid() });
