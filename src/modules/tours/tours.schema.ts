import { Currency, PricingType } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const tourListQuerySchema = paginationQuerySchema.extend({
  category: z.string().trim().optional(),
  featured: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  published: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const tourBodySchema = z.object({
  title: z.string().trim().min(3).max(160),
  slug: z.string().trim().min(2).max(180).optional(),
  category: z.string().trim().min(2).max(80),
  shortDescription: z.string().trim().min(5).max(500),
  fullDescription: z.string().trim().min(10),
  duration: z.string().trim().min(2).max(80),
  departureLocations: z.array(z.string().trim().min(1)).default([]),
  routeSummary: z.string().trim().max(300).optional().nullable(),
  mileageKm: z.number().int().min(0).optional().nullable(),
  coverImageUrl: z.string().url().optional().nullable(),
  pricingType: z.nativeEnum(PricingType).default('CUSTOM_QUOTE_ONLY'),
  currency: z.nativeEnum(Currency).default('USD'),
  basePriceMinor: z.number().int().min(0).optional().nullable(),
  pricingConfig: z.record(z.unknown()).optional().nullable(),
  published: z.boolean().default(false),
  featured: z.boolean().default(false),
  seoTitle: z.string().trim().max(160).optional().nullable(),
  seoDescription: z.string().trim().max(300).optional().nullable(),
  destinationIds: z.array(z.string().uuid()).optional(),
  images: z
    .array(
      z.object({
        url: z.string().url(),
        altText: z.string().trim().max(200).optional(),
        displayOrder: z.number().int().min(0).default(0),
      })
    )
    .optional(),
  itineraryItems: z
    .array(
      z.object({
        timeLabel: z.string().trim().max(60).optional(),
        title: z.string().trim().min(2).max(160),
        location: z.string().trim().max(160).optional(),
        description: z.string().trim().min(2),
        tip: z.string().trim().max(300).optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .optional(),
  highlights: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160),
        subtitle: z.string().trim().max(120).optional(),
        description: z.string().trim().min(2),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .optional(),
  inclusions: z.array(z.string().trim().min(1)).optional(),
  exclusions: z.array(z.string().trim().min(1)).optional(),
  faqs: z
    .array(
      z.object({
        question: z.string().trim().min(3),
        answer: z.string().trim().min(2),
      })
    )
    .optional(),
  optionalActivities: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(160),
        description: z.string().trim().min(2),
        duration: z.string().trim().max(80).optional(),
        priceMinor: z.number().int().min(0).optional().nullable(),
        currency: z.nativeEnum(Currency).default('USD'),
      })
    )
    .optional(),
});

export const updateTourSchema = tourBodySchema.partial();

export const publishToggleSchema = z.object({
  published: z.boolean(),
});

export const tourSlugParamSchema = z.object({ slug: z.string().trim().min(1) });
export const tourIdParamSchema = z.object({ id: z.string().uuid() });
