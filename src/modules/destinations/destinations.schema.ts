import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const destinationQuerySchema = paginationQuerySchema.extend({
  region: z.string().trim().optional(),
  published: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const destinationBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(140).optional(),
  region: z.string().trim().min(2).max(100),
  shortDescription: z.string().trim().min(5).max(500),
  description: z.string().trim().min(10),
  coverImageUrl: z.string().url().optional().nullable(),
  attractions: z.array(z.record(z.unknown())).optional(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  bestTimeToVisit: z.string().trim().max(150).optional().nullable(),
  driveFromColombo: z.string().trim().max(150).optional().nullable(),
  seoTitle: z.string().trim().max(160).optional().nullable(),
  seoDescription: z.string().trim().max(300).optional().nullable(),
  published: z.boolean().default(false),
  displayOrder: z.number().int().min(0).default(0),
  images: z
    .array(
      z.object({
        url: z.string().url(),
        altText: z.string().trim().max(200).optional(),
        displayOrder: z.number().int().min(0).default(0),
      })
    )
    .optional(),
});

export const updateDestinationSchema = destinationBodySchema.partial();

export const slugParamSchema = z.object({
  slug: z.string().trim().min(1),
});

export const uuidParamSchema = z.object({
  id: z.string().uuid(),
});
