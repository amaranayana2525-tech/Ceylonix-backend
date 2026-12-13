import express, { Router } from 'express';
import { MediaCategory } from '@prisma/client';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { validate } from '@/middleware/validate';
import { AppError } from '@/shared/errors/AppError';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as mediaService from './media.service';
import {
  ALLOWED_MEDIA_MIME_TYPES,
  MAX_MEDIA_SIZE_BYTES,
  completeUploadSchema,
  directUploadQuerySchema,
  mediaIdParamSchema,
  mediaQuerySchema,
  presignUploadSchema,
} from './media.schema';

export const adminMediaRouter = Router();

adminMediaRouter.use(authenticate);

adminMediaRouter.get(
  '/',
  requirePermission('media:read'),
  validate({ query: mediaQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      category?: MediaCategory;
      relatedEntity?: string;
      relatedEntityId?: string;
      search?: string;
    };
    const { items, total } = await mediaService.listMediaAssets(query);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminMediaRouter.post(
  '/presign',
  requirePermission('media:write'),
  validate({ body: presignUploadSchema }),
  asyncHandler(async (req, res) => {
    const presigned = await mediaService.createPresignedUpload(req.body);
    return sendSuccess(res, presigned, 'Presigned R2 upload URL generated');
  })
);

adminMediaRouter.post(
  '/complete',
  requirePermission('media:write'),
  validate({ body: completeUploadSchema }),
  asyncHandler(async (req, res) => {
    const asset = await mediaService.completeMediaUpload(
      req.body,
      req.user!.id,
      req.ip
    );
    return sendCreated(res, asset, 'Media asset saved');
  })
);

adminMediaRouter.post(
  '/upload',
  requirePermission('media:write'),
  validate({ query: directUploadQuerySchema }),
  express.raw({ type: [...ALLOWED_MEDIA_MIME_TYPES], limit: MAX_MEDIA_SIZE_BYTES }),
  asyncHandler(async (req, res) => {
    const rawContentType = String(req.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();

    if (
      !(ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(rawContentType)
    ) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Unsupported image format. Allowed: JPEG, PNG, WebP, AVIF.'
      );
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Uploaded image payload is empty.'
      );
    }

    const query = req.query as unknown as {
      filename: string;
      category: MediaCategory;
      altText?: string;
      relatedEntity?: string;
      relatedEntityId?: string;
    };

    const asset = await mediaService.uploadMediaDirect(
      {
        buffer: req.body,
        originalFilename: query.filename,
        contentType: rawContentType as (typeof ALLOWED_MEDIA_MIME_TYPES)[number],
        category: query.category,
        altText: query.altText,
        relatedEntity: query.relatedEntity,
        relatedEntityId: query.relatedEntityId,
      },
      req.user!.id,
      req.ip
    );

    return sendCreated(res, asset, 'Media asset uploaded');
  })
);

adminMediaRouter.delete(
  '/:id',
  requirePermission('media:write'),
  validate({ params: mediaIdParamSchema }),
  asyncHandler(async (req, res) => {
    const force = req.query.force === 'true';
    const result = await mediaService.deleteMediaAsset(
      String(req.params.id),
      force,
      req.user!.id,
      req.ip
    );
    return sendSuccess(res, result, 'Media asset deleted');
  })
);
