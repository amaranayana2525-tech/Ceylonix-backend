import { MediaCategory } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const ALLOWED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;

export const MAX_MEDIA_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const presignUploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  contentType: z.enum(ALLOWED_MEDIA_MIME_TYPES),
  fileSize: z.number().int().min(1).max(MAX_MEDIA_SIZE_BYTES),
  category: z.nativeEnum(MediaCategory).default('HOMEPAGE'),
  relatedEntity: z.string().trim().max(64).optional(),
  relatedEntityId: z.string().uuid().optional(),
});

export const completeUploadSchema = z.object({
  objectKey: z.string().trim().min(5).max(500),
  originalFilename: z.string().trim().min(1).max(255),
  contentType: z.enum(ALLOWED_MEDIA_MIME_TYPES),
  fileSize: z.number().int().min(1).max(MAX_MEDIA_SIZE_BYTES),
  width: z.number().int().positive().max(20000).optional(),
  height: z.number().int().positive().max(20000).optional(),
  altText: z.string().trim().max(255).optional(),
  category: z.nativeEnum(MediaCategory).default('HOMEPAGE'),
  relatedEntity: z.string().trim().max(64).optional(),
  relatedEntityId: z.string().uuid().optional(),
});

export const mediaQuerySchema = paginationQuerySchema.extend({
  category: z.nativeEnum(MediaCategory).optional(),
  relatedEntity: z.string().trim().max(64).optional(),
  relatedEntityId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
});

export const directUploadQuerySchema = z.object({
  filename: z.string().trim().min(1).max(255),
  category: z.nativeEnum(MediaCategory).default('HOMEPAGE'),
  altText: z.string().trim().max(255).optional(),
  relatedEntity: z.string().trim().max(64).optional(),
  relatedEntityId: z.string().uuid().optional(),
});

export const mediaIdParamSchema = z.object({
  id: z.string().uuid(),
});
