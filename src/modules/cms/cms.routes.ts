import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { publicSubmissionRateLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { recordAuditLog } from '@/modules/audit/audit.service';
import {
  createAdminNotification,
  queueEmailNotification,
} from '@/modules/notifications/notification.service';
import { AppError } from '@/shared/errors/AppError';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { getSkipTake, paginationQuerySchema } from '@/shared/utils/pagination';
import { normalizeEmail, normalizePhone } from '@/shared/utils/reference';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';

const PUBLIC_SAFE_SETTING_KEYS = new Set([
  'brand',
  'contact',
  'trustBadges',
  'socialLinks',
  'hero',
  'homepage',
  'policies',
  'footer',
  'siteContent',
  'globalSettings',
  'catalog_day_tours',
  'catalog_tour_packages',
  'catalog_transfers',
  'catalog_vehicles',
]);

const contactSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().max(40).optional(),
  subject: z.string().trim().min(2).max(200),
  message: z.string().trim().min(10).max(4000),
});

const faqInputSchema = z.object({
  category: z.string().trim().min(2).max(80).default('General'),
  question: z.string().trim().min(5).max(500),
  answer: z.string().trim().min(5).max(4000),
  published: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});

const pageContentSchema = z.object({
  title: z.string().trim().min(2).max(200),
  sections: z.record(z.unknown()),
  seoTitle: z.string().trim().max(200).optional(),
  seoDesc: z.string().trim().max(400).optional(),
  published: z.boolean().default(true),
});

const idParamSchema = z.object({ id: z.string().uuid() });
const slugParamSchema = z.object({ slug: z.string().trim().min(1).max(100) });

export const publicCmsRouter = Router();

publicCmsRouter.get(
  '/faqs',
  asyncHandler(async (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const faqs = await prisma.fAQ.findMany({
      where: {
        published: true,
        ...(category ? { category } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return sendSuccess(res, faqs);
  })
);

publicCmsRouter.get(
  '/site-content',
  asyncHandler(async (_req, res) => {
    const [settings, pages] = await Promise.all([
      prisma.siteSetting.findMany({
        where: { key: { in: Array.from(PUBLIC_SAFE_SETTING_KEYS) } },
      }),
      prisma.pageContent.findMany({
        where: { published: true },
        select: { slug: true, title: true, sections: true, seoTitle: true, seoDesc: true },
      }),
    ]);

    const settingsMap: Record<string, unknown> = {};
    for (const entry of settings) {
      settingsMap[entry.key] = entry.value;
    }

    const pagesMap: Record<string, unknown> = {};
    for (const page of pages) {
      pagesMap[page.slug] = page;
    }

    return sendSuccess(res, {
      settings: settingsMap,
      pages: pagesMap,
    });
  })
);

publicCmsRouter.get(
  '/pages/:slug',
  validate({ params: slugParamSchema }),
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug);
    const page = await prisma.pageContent.findFirst({
      where: { slug, published: true },
    });
    if (!page) {
      throw AppError.notFound('Page content not found');
    }
    return sendSuccess(res, page);
  })
);

publicCmsRouter.post(
  '/contact',
  publicSubmissionRateLimiter,
  validate({ body: contactSchema }),
  asyncHandler(async (req, res) => {
    const inquiry = await prisma.contactInquiry.create({
      data: {
        fullName: req.body.fullName,
        email: normalizeEmail(req.body.email),
        phone: normalizePhone(req.body.phone),
        subject: req.body.subject,
        message: req.body.message,
      },
    });

    await createAdminNotification({
      type: 'CONTACT_INQUIRY',
      title: `Contact inquiry: ${inquiry.subject}`,
      message: `${inquiry.fullName} (${inquiry.email}) sent a contact message.`,
      entityRef: inquiry.id,
    });

    await queueEmailNotification({
      template: 'CONTACT_SUBMISSION',
      recipient: env.ADMIN_NOTIFICATION_EMAIL,
      variables: {
        customerName: inquiry.fullName,
        email: inquiry.email,
        subject: inquiry.subject,
        message: inquiry.message,
      },
    });

    return sendCreated(
      res,
      { id: inquiry.id, createdAt: inquiry.createdAt },
      'Your message has been received. Our concierge team will respond shortly.'
    );
  })
);

export const adminCmsRouter = Router();

adminCmsRouter.use(authenticate);

adminCmsRouter.get(
  '/content',
  requirePermission('cms:write'),
  asyncHandler(async (_req, res) => {
    const [pages, faqs, settings] = await Promise.all([
      prisma.pageContent.findMany({ orderBy: { slug: 'asc' } }),
      prisma.fAQ.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      prisma.siteSetting.findMany({ orderBy: { key: 'asc' } }),
    ]);
    return sendSuccess(res, { pages, faqs, settings });
  })
);

adminCmsRouter.put(
  '/pages/:slug',
  requirePermission('cms:write'),
  validate({ params: slugParamSchema, body: pageContentSchema }),
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug);
    const page = await prisma.pageContent.upsert({
      where: { slug },
      create: {
        slug,
        title: req.body.title,
        sections: req.body.sections as Prisma.InputJsonValue,
        seoTitle: req.body.seoTitle,
        seoDesc: req.body.seoDesc,
        published: req.body.published,
      },
      update: {
        title: req.body.title,
        sections: req.body.sections as Prisma.InputJsonValue,
        seoTitle: req.body.seoTitle,
        seoDesc: req.body.seoDesc,
        published: req.body.published,
      },
    });

    await recordAuditLog({
      userId: req.user!.id,
      action: 'CMS_PAGE_UPSERT',
      entityType: 'PageContent',
      entityId: page.id,
      metadata: { slug: page.slug },
      ipAddress: req.ip,
    });

    return sendSuccess(res, page, 'Page content saved');
  })
);

adminCmsRouter.get(
  '/faqs',
  requirePermission('cms:write'),
  asyncHandler(async (_req, res) => {
    const faqs = await prisma.fAQ.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return sendSuccess(res, faqs);
  })
);

adminCmsRouter.post(
  '/faqs',
  requirePermission('cms:write'),
  validate({ body: faqInputSchema }),
  asyncHandler(async (req, res) => {
    const faq = await prisma.fAQ.create({ data: req.body });
    await recordAuditLog({
      userId: req.user!.id,
      action: 'FAQ_CREATE',
      entityType: 'FAQ',
      entityId: faq.id,
      ipAddress: req.ip,
    });
    return sendCreated(res, faq, 'FAQ created');
  })
);

adminCmsRouter.patch(
  '/faqs/:id',
  requirePermission('cms:write'),
  validate({ params: idParamSchema, body: faqInputSchema.partial() }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.fAQ.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound('FAQ not found');

    const faq = await prisma.fAQ.update({
      where: { id },
      data: req.body,
    });
    return sendSuccess(res, faq, 'FAQ updated');
  })
);

adminCmsRouter.delete(
  '/faqs/:id',
  requirePermission('cms:write'),
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.fAQ.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound('FAQ not found');
    await prisma.fAQ.delete({ where: { id } });
    return sendSuccess(res, { deleted: true, id }, 'FAQ deleted');
  })
);

adminCmsRouter.get(
  '/inquiries',
  requirePermission('bookings:read'),
  validate({ query: paginationQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as { page: number; limit: number };
    const { skip, take } = getSkipTake(query.page, query.limit);
    const [items, total] = await Promise.all([
      prisma.contactInquiry.findMany({
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.contactInquiry.count(),
    ]);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminCmsRouter.patch(
  '/inquiries/:id/handled',
  requirePermission('bookings:write'),
  validate({ params: idParamSchema, body: z.object({ handled: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.contactInquiry.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound('Contact inquiry not found');

    const updated = await prisma.contactInquiry.update({
      where: { id },
      data: { handled: req.body.handled },
    });
    return sendSuccess(res, updated, 'Contact inquiry status updated');
  })
);
