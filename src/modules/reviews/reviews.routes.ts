import { Router } from 'express';
import { Prisma, ReviewStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/config/database';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { publicSubmissionRateLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { recordAuditLog } from '@/modules/audit/audit.service';
import { createAdminNotification } from '@/modules/notifications/notification.service';
import { AppError } from '@/shared/errors/AppError';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { getSkipTake, paginationQuerySchema } from '@/shared/utils/pagination';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';

const publicReviewQuerySchema = paginationQuerySchema.extend({
  tourId: z.string().uuid().optional(),
  featured: z
    .string()
    .optional()
    .transform((v) => (v === 'true' ? true : v === 'false' ? false : undefined)),
});

const publicCreateReviewSchema = z.object({
  reviewerName: z.string().trim().min(2).max(100),
  reviewerCountry: z.string().trim().min(2).max(80).optional(),
  rating: z.number().int().min(1).max(5),
  reviewText: z.string().trim().min(10).max(2000),
  reviewImageUrls: z.array(z.string().url()).max(5).default([]),
  tourId: z.string().uuid().optional(),
  bookingReference: z.string().trim().max(40).optional(),
});

const adminReviewQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(ReviewStatus).optional(),
  featured: z
    .string()
    .optional()
    .transform((v) => (v === 'true' ? true : v === 'false' ? false : undefined)),
  search: z.string().trim().max(100).optional(),
});

const moderateReviewSchema = z.object({
  moderationStatus: z.nativeEnum(ReviewStatus).optional(),
  featured: z.boolean().optional(),
  adminReply: z.string().trim().max(1500).nullable().optional(),
});

const reviewIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const publicReviewsRouter = Router();

publicReviewsRouter.get(
  '/',
  validate({ query: publicReviewQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      tourId?: string;
      featured?: boolean;
    };
    const { skip, take } = getSkipTake(query.page, query.limit);

    const where: Prisma.ReviewWhereInput = {
      moderationStatus: 'APPROVED',
      ...(query.tourId ? { tourId: query.tourId } : {}),
      ...(query.featured !== undefined ? { featured: query.featured } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.review.findMany({
        where,
        skip,
        take,
        orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          reviewerName: true,
          reviewerCountry: true,
          rating: true,
          reviewText: true,
          reviewImageUrls: true,
          featured: true,
          adminReply: true,
          tourId: true,
          tour: { select: { title: true, slug: true } },
          createdAt: true,
        },
      }),
      prisma.review.count({ where }),
    ]);

    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

publicReviewsRouter.post(
  '/',
  publicSubmissionRateLimiter,
  validate({ body: publicCreateReviewSchema }),
  asyncHandler(async (req, res) => {
    let bookingId: string | undefined;
    let customerId: string | undefined;

    if (req.body.bookingReference) {
      const booking = await prisma.booking.findUnique({
        where: { bookingReference: req.body.bookingReference },
        select: { id: true, customerId: true },
      });
      if (booking) {
        bookingId = booking.id;
        customerId = booking.customerId;
      }
    }

    if (req.body.tourId) {
      const tour = await prisma.tour.findFirst({
        where: { id: req.body.tourId, deletedAt: null },
        select: { id: true },
      });
      if (!tour) {
        throw AppError.notFound('Referenced tour not found');
      }
    }

    // Always enters moderation queue as PENDING and unfeatured
    const review = await prisma.review.create({
      data: {
        reviewerName: req.body.reviewerName,
        reviewerCountry: req.body.reviewerCountry,
        rating: req.body.rating,
        reviewText: req.body.reviewText,
        reviewImageUrls: req.body.reviewImageUrls ?? [],
        tourId: req.body.tourId,
        bookingId,
        customerId,
        moderationStatus: 'PENDING',
        featured: false,
      },
      select: {
        id: true,
        reviewerName: true,
        reviewerCountry: true,
        rating: true,
        reviewText: true,
        moderationStatus: true,
        createdAt: true,
      },
    });

    await createAdminNotification({
      type: 'REVIEW_SUBMITTED',
      title: `New ${review.rating}★ review submitted`,
      message: `${review.reviewerName} submitted a review pending moderation.`,
      entityRef: review.id,
    });

    return sendCreated(
      res,
      review,
      'Thank you! Your review has been submitted for moderation.'
    );
  })
);

export const adminReviewsRouter = Router();

adminReviewsRouter.use(authenticate);

adminReviewsRouter.get(
  '/',
  requirePermission('reviews:moderate'),
  validate({ query: adminReviewQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      status?: ReviewStatus;
      featured?: boolean;
      search?: string;
    };
    const { skip, take } = getSkipTake(query.page, query.limit);

    const where: Prisma.ReviewWhereInput = {
      ...(query.status ? { moderationStatus: query.status } : {}),
      ...(query.featured !== undefined ? { featured: query.featured } : {}),
      ...(query.search
        ? {
            OR: [
              { reviewerName: { contains: query.search, mode: 'insensitive' } },
              { reviewerCountry: { contains: query.search, mode: 'insensitive' } },
              { reviewText: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.review.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          tour: { select: { id: true, title: true, slug: true } },
          booking: { select: { id: true, bookingReference: true } },
        },
      }),
      prisma.review.count({ where }),
    ]);

    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminReviewsRouter.patch(
  '/:id',
  requirePermission('reviews:moderate'),
  validate({ params: reviewIdParamSchema, body: moderateReviewSchema }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.review.findUnique({ where: { id } });
    if (!existing) {
      throw AppError.notFound('Review not found');
    }

    const updated = await prisma.review.update({
      where: { id },
      data: {
        ...(req.body.moderationStatus !== undefined
          ? { moderationStatus: req.body.moderationStatus }
          : {}),
        ...(req.body.featured !== undefined ? { featured: req.body.featured } : {}),
        ...(req.body.adminReply !== undefined
          ? { adminReply: req.body.adminReply }
          : {}),
      },
    });

    await recordAuditLog({
      userId: req.user!.id,
      action: 'REVIEW_MODERATE',
      entityType: 'Review',
      entityId: updated.id,
      metadata: {
        moderationStatus: updated.moderationStatus,
        featured: updated.featured,
      },
      ipAddress: req.ip,
    });

    return sendSuccess(res, updated, 'Review updated');
  })
);

adminReviewsRouter.delete(
  '/:id',
  requirePermission('reviews:moderate'),
  validate({ params: reviewIdParamSchema }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.review.findUnique({ where: { id } });
    if (!existing) {
      throw AppError.notFound('Review not found');
    }

    await prisma.review.delete({ where: { id } });

    await recordAuditLog({
      userId: req.user!.id,
      action: 'REVIEW_DELETE',
      entityType: 'Review',
      entityId: id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { deleted: true, id }, 'Review deleted');
  })
);
