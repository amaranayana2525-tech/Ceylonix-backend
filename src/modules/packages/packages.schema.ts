import { Currency, PricingType } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const packageListQuerySchema = paginationQuerySchema.extend({
  featured: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  published: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  customizable: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const packageDaySchema = z.object({
  dayNumber: z.number().int().min(1),
  title: z.string().trim().min(2).max(160),
  route: z.string().trim().max(200).optional().nullable(),
  distance: z.string().trim().max(80).optional().nullable(),
  overnight: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().min(2),
  optionalUpgrade: z.string().trim().max(240).optional().nullable(),
  sortOrder: z.number().int().min(0).optional(),
  activities: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160),
        description: z.string().trim().optional().nullable(),
      })
    )
    .optional(),
});

export const packageBodySchema = z.object({
  name: z.string().trim().min(3).max(180),
  slug: z.string().trim().min(2).max(200).optional(),
  durationDays: z.number().int().min(1).max(60),
  durationNights: z.number().int().min(0).max(59),
  shortDescription: z.string().trim().min(5).max(500),
  description: z.string().trim().min(10),
  routeSummary: z.string().trim().max(300).optional().nullable(),
  idealTravellerType: z.string().trim().max(160).optional().nullable(),
  accommodationSummary: z.string().trim().max(500).optional().nullable(),
  coverImageUrl: z.string().url().optional().nullable(),
  pricingType: z.nativeEnum(PricingType).default('CUSTOM_QUOTE_ONLY'),
  currency: z.nativeEnum(Currency).default('USD'),
  basePriceMinor: z.number().int().min(0).optional().nullable(),
  pricingConfig: z.record(z.unknown()).optional().nullable(),
  customizationEnabled: z.boolean().default(true),
  published: z.boolean().default(false),
  featured: z.boolean().default(false),
  seoTitle: z.string().trim().max(160).optional().nullable(),
  seoDescription: z.string().trim().max(300).optional().nullable(),
  destinationIds: z.array(z.string().uuid()).optional(),
  days: z.array(packageDaySchema).optional(),
  images: z
    .array(
      z.object({
        url: z.string().url(),
        altText: z.string().trim().max(200).optional(),
        displayOrder: z.number().int().min(0).default(0),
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
});

export const updatePackageSchema = packageBodySchema.partial();

export const reorderDaysSchema = z.object({
  dayIds: z.array(z.string().uuid()).min(1),
});

export const publishPackageSchema = z.object({
  published: z.boolean(),
});

export const packageSlugParamSchema = z.object({ slug: z.string().trim().min(1) });
export const packageIdParamSchema = z.object({ id: z.string().uuid() });
