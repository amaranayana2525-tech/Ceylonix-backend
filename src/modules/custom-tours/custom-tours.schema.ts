import { CustomTourStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const publicCustomTourSchema = z.object({
  arrivalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  numberOfDays: z.number().int().min(1).max(60).optional(),
  adults: z.number().int().min(1).max(50).default(2),
  children: z.number().int().min(0).max(40).default(0),
  pickupHub: z.string().trim().max(160).optional().nullable(),
  destinations: z.array(z.string().trim().min(1)).min(1),
  interests: z.array(z.string().trim().min(1)).default([]),
  vehiclePreference: z.string().trim().max(120).optional().nullable(),
  accommodationPreference: z.string().trim().max(120).optional().nullable(),
  budgetRange: z.string().trim().max(120).optional().nullable(),
  travelPace: z.string().trim().max(120).optional().nullable(),
  specialRequests: z.string().trim().max(2000).optional().nullable(),
  customer: z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    phone: z.string().trim().min(5).max(40),
    whatsapp: z.string().trim().max(40).optional().nullable(),
    country: z.string().trim().max(80).optional().nullable(),
  }),
});

export const adminCustomTourQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(CustomTourStatus).optional(),
});

export const updateCustomTourSchema = z.object({
  adminNotes: z.string().trim().max(2000).nullable().optional(),
  draftItinerary: z.array(z.record(z.unknown())).optional(),
  vehiclePreference: z.string().trim().max(120).optional(),
  accommodationPreference: z.string().trim().max(120).optional(),
});

export const updateCustomTourStatusSchema = z.object({
  status: z.nativeEnum(CustomTourStatus),
});

export const customTourNoteSchema = z.object({
  note: z.string().trim().min(1).max(2000),
});

export const customTourIdParamSchema = z.object({ id: z.string().uuid() });
