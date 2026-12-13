import { Prisma } from '@prisma/client';
import { prisma } from '@/config/database';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/errors/AppError';
import { getSkipTake } from '@/shared/utils/pagination';
import { slugify } from '@/shared/utils/reference';
import { recordAuditLog } from '@/modules/audit/audit.service';

const packageDetailInclude = {
  images: { orderBy: { displayOrder: 'asc' } },
  days: {
    orderBy: { sortOrder: 'asc' },
    include: { activities: { orderBy: { sortOrder: 'asc' } } },
  },
  inclusions: { orderBy: { sortOrder: 'asc' } },
  exclusions: { orderBy: { sortOrder: 'asc' } },
  faqs: { orderBy: { sortOrder: 'asc' } },
  destinations: {
    include: {
      destination: { select: { id: true, name: true, slug: true, region: true } },
    },
  },
} satisfies Prisma.TourPackageInclude;

export async function listPackages(
  query: {
    page: number;
    limit: number;
    search?: string;
    featured?: boolean;
    published?: boolean;
    customizable?: boolean;
  },
  isPublic: boolean
) {
  const where: Prisma.TourPackageWhereInput = {
    deletedAt: null,
    ...(isPublic ? { published: true } : query.published !== undefined ? { published: query.published } : {}),
    ...(query.featured !== undefined ? { featured: query.featured } : {}),
    ...(query.customizable !== undefined ? { customizationEnabled: query.customizable } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { shortDescription: { contains: query.search, mode: 'insensitive' } },
            { routeSummary: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.tourPackage.findMany({
      where,
      include: {
        images: { orderBy: { displayOrder: 'asc' } },
        days: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: [{ featured: 'desc' }, { durationDays: 'asc' }],
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.tourPackage.count({ where }),
  ]);

  return { items, total };
}

export async function getPackageBySlugPublic(slug: string) {
  const pkg = await prisma.tourPackage.findFirst({
    where: { slug, published: true, deletedAt: null },
    include: packageDetailInclude,
  });
  if (!pkg) throw new NotFoundError('Tour package not found');
  return pkg;
}

export async function getPackageByIdAdmin(id: string) {
  const pkg = await prisma.tourPackage.findFirst({
    where: { id, deletedAt: null },
    include: packageDetailInclude,
  });
  if (!pkg) throw new NotFoundError('Tour package not found');
  return pkg;
}

export async function createPackage(data: Record<string, unknown>, actorId: string) {
  const name = String(data.name);
  const slug = slugify(String(data.slug || name));

  const existing = await prisma.tourPackage.findUnique({ where: { slug } });
  if (existing && !existing.deletedAt) {
    throw new ConflictError(`Package slug "${slug}" already exists`);
  }

  const days = (data.days as Array<Record<string, unknown>>) || [];
  const images = (data.images as Array<{ url: string; altText?: string; displayOrder?: number }>) || [];
  const inclusions = (data.inclusions as string[]) || [];
  const exclusions = (data.exclusions as string[]) || [];
  const faqs = (data.faqs as Array<{ question: string; answer: string }>) || [];
  const destinationIds = (data.destinationIds as string[]) || [];

  const created = await prisma.tourPackage.create({
    data: {
      name,
      slug,
      durationDays: Number(data.durationDays),
      durationNights: Number(data.durationNights),
      shortDescription: String(data.shortDescription),
      description: String(data.description),
      routeSummary: (data.routeSummary as string | null | undefined) ?? null,
      idealTravellerType: (data.idealTravellerType as string | null | undefined) ?? null,
      accommodationSummary: (data.accommodationSummary as string | null | undefined) ?? null,
      coverImageUrl: (data.coverImageUrl as string | null | undefined) ?? null,
      pricingType:
        (data.pricingType as Prisma.TourPackageCreateInput['pricingType']) || 'CUSTOM_QUOTE_ONLY',
      currency: (data.currency as Prisma.TourPackageCreateInput['currency']) || 'USD',
      basePriceMinor: (data.basePriceMinor as number | null | undefined) ?? null,
      pricingConfig: (data.pricingConfig as Prisma.InputJsonValue | undefined) ?? undefined,
      customizationEnabled: Boolean(data.customizationEnabled ?? true),
      published: Boolean(data.published ?? false),
      featured: Boolean(data.featured ?? false),
      seoTitle: (data.seoTitle as string | null | undefined) ?? null,
      seoDescription: (data.seoDescription as string | null | undefined) ?? null,
      days: days.length
        ? {
            create: days.map((d, i) => ({
              dayNumber: Number(d.dayNumber ?? i + 1),
              title: String(d.title),
              route: d.route ? String(d.route) : null,
              distance: d.distance ? String(d.distance) : null,
              overnight: d.overnight ? String(d.overnight) : null,
              description: String(d.description),
              optionalUpgrade: d.optionalUpgrade ? String(d.optionalUpgrade) : null,
              sortOrder: typeof d.sortOrder === 'number' ? d.sortOrder : i,
              activities: Array.isArray(d.activities)
                ? {
                    create: (d.activities as Array<{ title: string; description?: string }>).map(
                      (act, j) => ({
                        title: act.title,
                        description: act.description ?? null,
                        sortOrder: j,
                      })
                    ),
                  }
                : undefined,
            })),
          }
        : undefined,
      images: images.length
        ? {
            create: images.map((img, i) => ({
              url: img.url,
              altText: img.altText,
              displayOrder: img.displayOrder ?? i,
            })),
          }
        : undefined,
      inclusions: inclusions.length
        ? { create: inclusions.map((text, i) => ({ text, sortOrder: i })) }
        : undefined,
      exclusions: exclusions.length
        ? { create: exclusions.map((text, i) => ({ text, sortOrder: i })) }
        : undefined,
      faqs: faqs.length
        ? { create: faqs.map((f, i) => ({ question: f.question, answer: f.answer, sortOrder: i })) }
        : undefined,
      destinations: destinationIds.length
        ? { create: destinationIds.map((destinationId) => ({ destinationId })) }
        : undefined,
    },
    include: packageDetailInclude,
  });

  await recordAuditLog({
    userId: actorId,
    action: 'PACKAGE_CREATED',
    entityType: 'TourPackage',
    entityId: created.id,
  });

  return created;
}

export async function updatePackage(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getPackageByIdAdmin(id);

  const days = data.days as Array<Record<string, unknown>> | undefined;
  const images = data.images as Array<{ url: string; altText?: string; displayOrder?: number }> | undefined;
  const inclusions = data.inclusions as string[] | undefined;
  const exclusions = data.exclusions as string[] | undefined;
  const faqs = data.faqs as Array<{ question: string; answer: string }> | undefined;
  const destinationIds = data.destinationIds as string[] | undefined;

  const scalar: Record<string, unknown> = { ...data };
  for (const rel of ['days', 'images', 'inclusions', 'exclusions', 'faqs', 'destinationIds']) {
    delete scalar[rel];
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (days) await tx.packageDay.deleteMany({ where: { packageId: id } });
    if (images) await tx.packageImage.deleteMany({ where: { packageId: id } });
    if (inclusions) await tx.packageInclusion.deleteMany({ where: { packageId: id } });
    if (exclusions) await tx.packageExclusion.deleteMany({ where: { packageId: id } });
    if (faqs) await tx.packageFAQ.deleteMany({ where: { packageId: id } });
    if (destinationIds) await tx.packageDestination.deleteMany({ where: { packageId: id } });

    return tx.tourPackage.update({
      where: { id },
      data: {
        ...(scalar as Prisma.TourPackageUpdateInput),
        ...(days
          ? {
              days: {
                create: days.map((d, i) => ({
                  dayNumber: Number(d.dayNumber ?? i + 1),
                  title: String(d.title),
                  route: d.route ? String(d.route) : null,
                  distance: d.distance ? String(d.distance) : null,
                  overnight: d.overnight ? String(d.overnight) : null,
                  description: String(d.description),
                  optionalUpgrade: d.optionalUpgrade ? String(d.optionalUpgrade) : null,
                  sortOrder: typeof d.sortOrder === 'number' ? d.sortOrder : i,
                  activities: Array.isArray(d.activities)
                    ? {
                        create: (d.activities as Array<{ title: string; description?: string }>).map(
                          (act, j) => ({
                            title: act.title,
                            description: act.description ?? null,
                            sortOrder: j,
                          })
                        ),
                      }
                    : undefined,
                })),
              },
            }
          : {}),
        ...(images
          ? {
              images: {
                create: images.map((img, i) => ({
                  url: img.url,
                  altText: img.altText,
                  displayOrder: img.displayOrder ?? i,
                })),
              },
            }
          : {}),
        ...(inclusions
          ? { inclusions: { create: inclusions.map((text, i) => ({ text, sortOrder: i })) } }
          : {}),
        ...(exclusions
          ? { exclusions: { create: exclusions.map((text, i) => ({ text, sortOrder: i })) } }
          : {}),
        ...(faqs
          ? {
              faqs: {
                create: faqs.map((f, i) => ({
                  question: f.question,
                  answer: f.answer,
                  sortOrder: i,
                })),
              },
            }
          : {}),
        ...(destinationIds
          ? { destinations: { create: destinationIds.map((destinationId) => ({ destinationId })) } }
          : {}),
      },
      include: packageDetailInclude,
    });
  });

  await recordAuditLog({
    userId: actorId,
    action: 'PACKAGE_UPDATED',
    entityType: 'TourPackage',
    entityId: id,
  });

  return updated;
}

export async function reorderPackageDays(id: string, dayIds: string[], actorId: string) {
  const pkg = await getPackageByIdAdmin(id);
  const existingIds = new Set(pkg.days.map((d) => d.id));
  for (const dayId of dayIds) {
    if (!existingIds.has(dayId)) {
      throw new BadRequestError(`Day ID ${dayId} does not belong to package ${id}`);
    }
  }

  await prisma.$transaction(
    dayIds.map((dayId, idx) =>
      prisma.packageDay.update({
        where: { id: dayId },
        data: { sortOrder: idx, dayNumber: idx + 1 },
      })
    )
  );

  await recordAuditLog({
    userId: actorId,
    action: 'PACKAGE_DAYS_REORDERED',
    entityType: 'TourPackage',
    entityId: id,
  });

  return getPackageByIdAdmin(id);
}

export async function togglePackagePublish(id: string, published: boolean, actorId: string) {
  await getPackageByIdAdmin(id);
  const updated = await prisma.tourPackage.update({
    where: { id },
    data: { published },
    select: { id: true, name: true, slug: true, published: true },
  });
  await recordAuditLog({
    userId: actorId,
    action: published ? 'PACKAGE_PUBLISHED' : 'PACKAGE_UNPUBLISHED',
    entityType: 'TourPackage',
    entityId: id,
  });
  return updated;
}

export async function deletePackage(id: string, actorId: string) {
  await getPackageByIdAdmin(id);
  await prisma.tourPackage.update({
    where: { id },
    data: { deletedAt: new Date(), published: false },
  });
  await recordAuditLog({
    userId: actorId,
    action: 'PACKAGE_DELETED',
    entityType: 'TourPackage',
    entityId: id,
  });
}
