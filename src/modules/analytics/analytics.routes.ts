import { Router } from 'express';
import { prisma } from '@/config/database';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendSuccess } from '@/shared/utils/response';

export const adminAnalyticsRouter = Router();

adminAnalyticsRouter.use(authenticate);
adminAnalyticsRouter.use(requirePermission('analytics:view'));

adminAnalyticsRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [
      totalBookings,
      newInquiries,
      confirmedBookings,
      monthlyBookings,
      totalCustomers,
      totalCustomTours,
      pendingReviews,
      quotationsByStatus,
      acceptedQuotationsTotal,
    ] = await Promise.all([
      prisma.booking.count({ where: { deletedAt: null } }),
      prisma.booking.count({ where: { deletedAt: null, status: 'NEW_INQUIRY' } }),
      prisma.booking.count({
        where: { deletedAt: null, status: { in: ['CONFIRMED', 'PAID', 'COMPLETED'] } },
      }),
      prisma.booking.count({
        where: { deletedAt: null, createdAt: { gte: startOfMonth } },
      }),
      prisma.customer.count(),
      prisma.customTourRequest.count({ where: { deletedAt: null } }),
      prisma.review.count({ where: { moderationStatus: 'PENDING' } }),
      prisma.quotation.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { totalMinor: true },
      }),
      prisma.quotation.aggregate({
        where: { status: 'ACCEPTED' },
        _sum: { totalMinor: true },
        _count: { _all: true },
      }),
    ]);

    return sendSuccess(res, {
      kpis: {
        totalBookings,
        newInquiries,
        confirmedBookings,
        monthlyBookings,
        totalCustomers,
        totalCustomTours,
        pendingReviews,
        acceptedQuotationsCount: acceptedQuotationsTotal._count._all,
        acceptedQuotationsTotalMinor: acceptedQuotationsTotal._sum.totalMinor ?? 0,
      },
      quotationsByStatus: quotationsByStatus.map((row) => ({
        status: row.status,
        count: row._count._all,
        totalMinor: row._sum.totalMinor ?? 0,
      })),
    });
  })
);

adminAnalyticsRouter.get(
  '/bookings',
  asyncHandler(async (_req, res) => {
    const [byStatus, byServiceType, recentBookings] = await Promise.all([
      prisma.booking.groupBy({
        by: ['status'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      prisma.booking.groupBy({
        by: ['serviceType'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      prisma.booking.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          bookingReference: true,
          serviceType: true,
          status: true,
          travelDate: true,
          createdAt: true,
          customer: { select: { fullName: true, country: true } },
        },
      }),
    ]);

    return sendSuccess(res, {
      byStatus: byStatus.map((s) => ({ status: s.status, count: s._count._all })),
      byServiceType: byServiceType.map((s) => ({
        serviceType: s.serviceType,
        count: s._count._all,
      })),
      recentBookings,
    });
  })
);

adminAnalyticsRouter.get(
  '/revenue',
  asyncHandler(async (_req, res) => {
    const [byCurrencyAndStatus, acceptedByCurrency] = await Promise.all([
      prisma.quotation.groupBy({
        by: ['currency', 'status'],
        _count: { _all: true },
        _sum: { totalMinor: true },
      }),
      prisma.quotation.groupBy({
        by: ['currency'],
        where: { status: 'ACCEPTED' },
        _count: { _all: true },
        _sum: { totalMinor: true },
      }),
    ]);

    return sendSuccess(res, {
      byCurrencyAndStatus: byCurrencyAndStatus.map((row) => ({
        currency: row.currency,
        status: row.status,
        count: row._count._all,
        totalMinor: row._sum.totalMinor ?? 0,
      })),
      acceptedByCurrency: acceptedByCurrency.map((row) => ({
        currency: row.currency,
        count: row._count._all,
        totalMinor: row._sum.totalMinor ?? 0,
      })),
    });
  })
);

adminAnalyticsRouter.get(
  '/popular-tours',
  asyncHandler(async (_req, res) => {
    const [tourBookings, packageBookings] = await Promise.all([
      prisma.booking.groupBy({
        by: ['tourId'],
        where: { deletedAt: null, tourId: { not: null } },
        _count: { _all: true },
      }),
      prisma.booking.groupBy({
        by: ['packageId'],
        where: { deletedAt: null, packageId: { not: null } },
        _count: { _all: true },
      }),
    ]);

    const tourIds = tourBookings.map((t) => t.tourId!).filter(Boolean);
    const packageIds = packageBookings.map((p) => p.packageId!).filter(Boolean);

    const [tours, packages] = await Promise.all([
      tourIds.length
        ? prisma.tour.findMany({
            where: { id: { in: tourIds } },
            select: { id: true, title: true, slug: true },
          })
        : [],
      packageIds.length
        ? prisma.tourPackage.findMany({
            where: { id: { in: packageIds } },
            select: { id: true, name: true, slug: true },
          })
        : [],
    ]);

    const tourMap = new Map(tours.map((t) => [t.id, t]));
    const pkgMap = new Map(packages.map((p) => [p.id, p]));

    return sendSuccess(res, {
      topTours: tourBookings
        .map((row) => ({
          tour: row.tourId ? tourMap.get(row.tourId) ?? null : null,
          bookingsCount: row._count._all,
        }))
        .sort((a, b) => b.bookingsCount - a.bookingsCount),
      topPackages: packageBookings
        .map((row) => ({
          tourPackage: row.packageId ? pkgMap.get(row.packageId) ?? null : null,
          bookingsCount: row._count._all,
        }))
        .sort((a, b) => b.bookingsCount - a.bookingsCount),
    });
  })
);

adminAnalyticsRouter.get(
  '/quotations',
  asyncHandler(async (_req, res) => {
    const byStatus = await prisma.quotation.groupBy({
      by: ['status'],
      _count: { _all: true },
      _sum: { totalMinor: true },
    });

    const totalCount = byStatus.reduce((acc, r) => acc + r._count._all, 0);
    const acceptedCount =
      byStatus.find((r) => r.status === 'ACCEPTED')?._count._all ?? 0;

    return sendSuccess(res, {
      totalQuotations: totalCount,
      acceptedQuotations: acceptedCount,
      acceptanceRatePercent:
        totalCount > 0 ? Math.round((acceptedCount / totalCount) * 10000) / 100 : 0,
      breakdown: byStatus.map((r) => ({
        status: r.status,
        count: r._count._all,
        totalMinor: r._sum.totalMinor ?? 0,
      })),
    });
  })
);
