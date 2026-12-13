import { Currency, PricingType } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const transferQuerySchema = paginationQuerySchema.extend({
  popular: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  published: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const transferRouteBodySchema = z.object({
  title: z.string().trim().min(3).max(160),
  slug: z.string().trim().min(2).max(180).optional(),
  pickupLocation: z.string().trim().min(2).max(160),
  dropoffLocation: z.string().trim().min(2).max(160),
  routeDescription: z.string().trim().min(5),
  highway: z.string().trim().max(120).optional().nullable(),
  distanceKm: z.number().int().positive().optional().nullable(),
  estimatedDuration: z.string().trim().max(80).optional().nullable(),
  coverImageUrl: z.string().url().optional().nullable(),
  pricingType: z.nativeEnum(PricingType).default('CUSTOM_QUOTE_ONLY'),
  published: z.boolean().default(false),
  popular: z.boolean().default(false),
  displayOrder: z.number().int().min(0).default(0),
  vehicleCategoryIds: z.array(z.string().uuid()).optional(),
  pricing: z
    .array(
      z.object({
        vehicleCategoryId: z.string().uuid(),
        pricingType: z.nativeEnum(PricingType).default('CUSTOM_QUOTE_ONLY'),
        currency: z.nativeEnum(Currency).default('USD'),
        amountMinor: z.number().int().min(0).optional().nullable(),
        notes: z.string().trim().max(200).optional().nullable(),
      })
    )
    .optional(),
});

export const updateTransferRouteSchema = transferRouteBodySchema.partial();

export const transferSlugParamSchema = z.object({ slug: z.string().trim().min(1) });
export const transferIdParamSchema = z.object({ id: z.string().uuid() });
