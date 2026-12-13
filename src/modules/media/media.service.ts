import crypto from 'crypto';
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { MediaCategory, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { getR2Client, isR2Configured } from '@/config/storage';
import { recordAuditLog } from '@/modules/audit/audit.service';
import { AppError } from '@/shared/errors/AppError';
import { getSkipTake } from '@/shared/utils/pagination';
import {
  ALLOWED_MEDIA_MIME_TYPES,
  MAX_MEDIA_SIZE_BYTES,
  completeUploadSchema,
  presignUploadSchema,
} from './media.schema';

type PresignInput = z.infer<typeof presignUploadSchema>;
type CompleteUploadInput = z.infer<typeof completeUploadSchema>;

function sanitizeFilename(filename: string): string {
  const base = filename.replace(/[/\\]/g, '').trim();
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-');
  return safe || 'asset';
}

function buildPublicUrl(objectKey: string): string {
  if (env.R2_PUBLIC_BASE_URL) {
    return `${env.R2_PUBLIC_BASE_URL.replace(/\/$/, '')}/${objectKey}`;
  }
  const baseEndpoint = (
    env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
  ).replace(/\/$/, '');
  return `${baseEndpoint}/${env.R2_BUCKET_NAME}/${objectKey}`;
}

function buildObjectKey(category: MediaCategory, filename: string): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const uniqueId = crypto.randomUUID();
  const safeName = sanitizeFilename(filename);
  return `${category.toLowerCase()}/${yyyy}/${mm}/${uniqueId}-${safeName}`;
}

export async function createPresignedUpload(input: PresignInput) {
  if (!isR2Configured()) {
    throw new AppError(
      503,
      'STORAGE_NOT_CONFIGURED',
      'Cloudflare R2 storage is not configured on this server'
    );
  }

  const objectKey = buildObjectKey(input.category, input.filename);

  const client = getR2Client();
  const command = new PutObjectCommand({
    Bucket: env.R2_BUCKET_NAME,
    Key: objectKey,
    ContentType: input.contentType,
  });

  const expiresInSeconds = 300;
  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: expiresInSeconds,
  });

  return {
    uploadUrl,
    objectKey,
    publicUrl: buildPublicUrl(objectKey),
    expiresInSeconds,
    requiredHeaders: {
      'Content-Type': input.contentType,
    },
  };
}

export async function completeMediaUpload(
  input: CompleteUploadInput,
  actorId?: string,
  ipAddress?: string
) {
  if (!isR2Configured()) {
    throw new AppError(
      503,
      'STORAGE_NOT_CONFIGURED',
      'Cloudflare R2 storage is not configured on this server'
    );
  }

  const existingByKey = await prisma.mediaAsset.findUnique({
    where: { objectKey: input.objectKey },
  });
  if (existingByKey) {
    return existingByKey;
  }

  const client = getR2Client();
  let actualFileSize = input.fileSize;
  try {
    const head = await client.send(
      new HeadObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: input.objectKey,
      })
    );
    if (typeof head.ContentLength === 'number' && head.ContentLength > 0) {
      actualFileSize = head.ContentLength;
    }
  } catch {
    throw new AppError(
      400,
      'OBJECT_NOT_UPLOADED',
      'Uploaded object was not found in Cloudflare R2 bucket'
    );
  }

  const publicUrl = buildPublicUrl(input.objectKey);

  const asset = await prisma.mediaAsset.create({
    data: {
      originalFilename: input.originalFilename,
      objectKey: input.objectKey,
      publicUrl,
      contentType: input.contentType,
      fileSize: actualFileSize,
      width: input.width,
      height: input.height,
      altText: input.altText,
      category: input.category,
      relatedEntity: input.relatedEntity,
      relatedEntityId: input.relatedEntityId,
      uploadedById: actorId,
    },
  });

  await recordAuditLog({
    userId: actorId,
    action: 'MEDIA_UPLOAD_COMPLETE',
    entityType: 'MediaAsset',
    entityId: asset.id,
    metadata: { objectKey: asset.objectKey, category: asset.category },
    ipAddress,
  });

  return asset;
}

export async function uploadMediaDirect(
  input: {
    buffer: Buffer;
    originalFilename: string;
    contentType: (typeof ALLOWED_MEDIA_MIME_TYPES)[number];
    category: MediaCategory;
    altText?: string;
    relatedEntity?: string;
    relatedEntityId?: string;
  },
  actorId?: string,
  ipAddress?: string
) {
  if (!isR2Configured()) {
    throw new AppError(
      503,
      'STORAGE_NOT_CONFIGURED',
      'Cloudflare R2 storage is not configured on this server'
    );
  }

  if (
    !Buffer.isBuffer(input.buffer) ||
    input.buffer.length === 0 ||
    input.buffer.length > MAX_MEDIA_SIZE_BYTES
  ) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Image file must be between 1 byte and 10 MB'
    );
  }

  const objectKey = buildObjectKey(input.category, input.originalFilename);
  const client = getR2Client();

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: objectKey,
        Body: input.buffer,
        ContentType: input.contentType,
      })
    );
  } catch (err) {
    const awsErr = err as {
      name?: string;
      Code?: string;
      $metadata?: { httpStatusCode?: number };
    };
    const isAccessDenied =
      awsErr?.name === 'AccessDenied' ||
      awsErr?.Code === 'AccessDenied' ||
      awsErr?.$metadata?.httpStatusCode === 403;

    if (isAccessDenied) {
      throw new AppError(
        403,
        'R2_ACCESS_DENIED',
        'Cloudflare R2 rejected the upload (AccessDenied). Update R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY in ceylonix-api/.env with an Object Read & Write token and restart the API.'
      );
    }

    throw new AppError(
      502,
      'R2_UPLOAD_FAILED',
      `Cloudflare R2 upload failed: ${err instanceof Error ? err.message : 'Storage error'}`
    );
  }

  const publicUrl = buildPublicUrl(objectKey);

  const asset = await prisma.mediaAsset.create({
    data: {
      originalFilename: input.originalFilename,
      objectKey,
      publicUrl,
      contentType: input.contentType,
      fileSize: input.buffer.length,
      altText: input.altText,
      category: input.category,
      relatedEntity: input.relatedEntity,
      relatedEntityId: input.relatedEntityId,
      uploadedById: actorId,
    },
  });

  await recordAuditLog({
    userId: actorId,
    action: 'MEDIA_UPLOAD_COMPLETE',
    entityType: 'MediaAsset',
    entityId: asset.id,
    metadata: { objectKey: asset.objectKey, category: asset.category, mode: 'direct' },
    ipAddress,
  });

  return asset;
}

export async function listMediaAssets(query: {
  page: number;
  limit: number;
  category?: MediaCategory;
  relatedEntity?: string;
  relatedEntityId?: string;
  search?: string;
}) {
  const { skip, take } = getSkipTake(query.page, query.limit);

  const where: Prisma.MediaAssetWhereInput = {
    ...(query.category ? { category: query.category } : {}),
    ...(query.relatedEntity ? { relatedEntity: query.relatedEntity } : {}),
    ...(query.relatedEntityId ? { relatedEntityId: query.relatedEntityId } : {}),
    ...(query.search
      ? {
          OR: [
            { originalFilename: { contains: query.search, mode: 'insensitive' } },
            { altText: { contains: query.search, mode: 'insensitive' } },
            { objectKey: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.mediaAsset.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        uploadedBy: { select: { id: true, fullName: true } },
      },
    }),
    prisma.mediaAsset.count({ where }),
  ]);

  return { items, total };
}

export async function deleteMediaAsset(
  id: string,
  force = false,
  actorId?: string,
  ipAddress?: string
) {
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (!asset) {
    throw AppError.notFound('Media asset not found');
  }

  if (!force) {
    const url = asset.publicUrl;
    const [destRef, tourRef, pkgRef, routeRef, vehicleCatRef] = await Promise.all([
      prisma.destination.count({ where: { coverImageUrl: url, deletedAt: null } }),
      prisma.tour.count({ where: { coverImageUrl: url, deletedAt: null } }),
      prisma.tourPackage.count({ where: { coverImageUrl: url, deletedAt: null } }),
      prisma.transferRoute.count({ where: { coverImageUrl: url, deletedAt: null } }),
      prisma.vehicleCategory.count({ where: { imageUrl: url } }),
    ]);

    const totalRefs = destRef + tourRef + pkgRef + routeRef + vehicleCatRef;
    if (totalRefs > 0) {
      throw new AppError(
        409,
        'MEDIA_IN_USE',
        'Media asset is currently referenced by catalog items. Pass force=true to override.',
        [{ references: totalRefs }]
      );
    }
  }

  if (isR2Configured()) {
    const client = getR2Client();
    await client.send(
      new DeleteObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: asset.objectKey,
      })
    );
  }

  await prisma.mediaAsset.delete({ where: { id } });

  await recordAuditLog({
    userId: actorId,
    action: 'MEDIA_DELETE',
    entityType: 'MediaAsset',
    entityId: id,
    metadata: { objectKey: asset.objectKey, forced: force },
    ipAddress,
  });

  return { deleted: true, id };
}
