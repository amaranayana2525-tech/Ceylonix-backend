import { Prisma } from '@prisma/client';
import { prisma } from '@/config/database';
import { ConflictError, NotFoundError } from '@/shared/errors/AppError';
import { getSkipTake } from '@/shared/utils/pagination';
import { slugify } from '@/shared/utils/reference';
import { recordAuditLog } from '@/modules/audit/audit.service';

const tourDetailInclude = {
  images: { orderBy: { displayOrder: 'asc' } },
  itineraryItems: { orderBy: { sortOrder: 'asc' } },
  highlights: { orderBy: { sortOrder: 'asc' } },
  inclusions: { orderBy: { sortOrder: 'asc' } },
  exclusions: { orderBy: { sortOrder: 'asc' } },
  faqs: { orderBy: { sortOrder: 'asc' } },
  optionalActivities: { orderBy: { sortOrder: 'asc' } },
  destinations: {
    include: {
      destination: { select: { id: true, name: true, slug: true, region: true } },
    },
  },
} satisfies Prisma.TourInclude;

export async function listTours(
  query: {
    page: number;
    limit: number;
    search?: string;
    category?: string;
    featured?: boolean;
    published?: boolean;
  },
  isPublic: boolean
) {
  const where: Prisma.TourWhereInput = {
    deletedAt: null,
    ...(isPublic ? { published: true } : query.published !== undefined ? { published: query.published } : {}),
    ...(query.category ? { category: { equals: query.category, mode: 'insensitive' } } : {}),
    ...(query.featured !== undefined ? { featured: query.featured } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' } },
            { shortDescription: { contains: query.search, mode: 'insensitive' } },
            { category: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.tour.findMany({
      where,
      include: {
        images: { orderBy: { displayOrder: 'asc' } },
        highlights: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.tour.count({ where }),
  ]);

  return { items, total };
}

export async function getTourBySlugPublic(slug: string) {
  const tour = await prisma.tour.findFirst({
    where: { slug, published: true, deletedAt: null },
    include: tourDetailInclude,
  });
  if (!tour) throw new NotFoundError('Day tour not found');
  return tour;
}

export async function getTourByIdAdmin(id: string) {
  const tour = await prisma.tour.findFirst({
    where: { id, deletedAt: null },
    include: tourDetailInclude,
  });
  if (!tour) throw new NotFoundError('Day tour not found');
  return tour;
}

export async function createTour(data: Record<string, unknown>, actorId: string) {
  const title = String(data.title);
  const slug = slugify(String(data.slug || title));

  const existing = await prisma.tour.findUnique({ where: { slug } });
  if (existing && !existing.deletedAt) {
    throw new ConflictError(`Day tour slug "${slug}" already exists`);
  }

  const images = (data.images as Array<{ url: string; altText?: string; displayOrder?: number }>) || [];
  const itineraryItems = (data.itineraryItems as Array<Record<string, unknown>>) || [];
  const highlights = (data.highlights as Array<Record<string, unknown>>) || [];
  const inclusions = (data.inclusions as string[]) || [];
  const exclusions = (data.exclusions as string[]) || [];
  const faqs = (data.faqs as Array<{ question: string; answer: string }>) || [];
  const optionalActivities = (data.optionalActivities as Array<Record<string, unknown>>) || [];
  const destinationIds = (data.destinationIds as string[]) || [];

  const created = await prisma.tour.create({
    data: {
      title,
      slug,
      category: String(data.category),
      shortDescription: String(data.shortDescription),
      fullDescription: String(data.fullDescription),
      duration: String(data.duration),
      departureLocations: (data.departureLocations as string[]) || [],
      routeSummary: (data.routeSummary as string | null | undefined) ?? null,
      mileageKm: (data.mileageKm as number | null | undefined) ?? null,
      coverImageUrl: (data.coverImageUrl as string | null | undefined) ?? null,
      pricingType: (data.pricingType as Prisma.TourCreateInput['pricingType']) || 'CUSTOM_QUOTE_ONLY',
      currency: (data.currency as Prisma.TourCreateInput['currency']) || 'USD',
      basePriceMinor: (data.basePriceMinor as number | null | undefined) ?? null,
      pricingConfig: (data.pricingConfig as Prisma.InputJsonValue | undefined) ?? undefined,
      published: Boolean(data.published ?? false),
      featured: Boolean(data.featured ?? false),
      seoTitle: (data.seoTitle as string | null | undefined) ?? null,
      seoDescription: (data.seoDescription as string | null | undefined) ?? null,
      images: images.length
        ? {
            create: images.map((img, i) => ({
              url: img.url,
              altText: img.altText,
              displayOrder: img.displayOrder ?? i,
            })),
          }
        : undefined,
      itineraryItems: itineraryItems.length
        ? {
            create: itineraryItems.map((item, i) => ({
              timeLabel: item.timeLabel ? String(item.timeLabel) : null,
              title: String(item.title),
              location: item.location ? String(item.location) : null,
              description: String(item.description),
              tip: item.tip ? String(item.tip) : null,
              sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : i,
            })),
          }
        : undefined,
      highlights: highlights.length
        ? {
            create: highlights.map((h, i) => ({
              title: String(h.title),
              subtitle: h.subtitle ? String(h.subtitle) : null,
              description: String(h.description),
              sortOrder: typeof h.sortOrder === 'number' ? h.sortOrder : i,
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
      optionalActivities: optionalActivities.length
        ? {
            create: optionalActivities.map((act, i) => ({
              name: String(act.name),
              description: String(act.description),
              duration: act.duration ? String(act.duration) : null,
              priceMinor: typeof act.priceMinor === 'number' ? act.priceMinor : null,
              currency: (act.currency as 'USD' | 'LKR') || 'USD',
              sortOrder: i,
            })),
          }
        : undefined,
      destinations: destinationIds.length
        ? { create: destinationIds.map((destinationId) => ({ destinationId })) }
        : undefined,
    },
    include: tourDetailInclude,
  });

  await recordAuditLog({
    userId: actorId,
    action: 'TOUR_CREATED',
    entityType: 'Tour',
    entityId: created.id,
  });

  return created;
}

export async function updateTour(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getTourByIdAdmin(id);

  const images = data.images as Array<{ url: string; altText?: string; displayOrder?: number }> | undefined;
  const itineraryItems = data.itineraryItems as Array<Record<string, unknown>> | undefined;
  const highlights = data.highlights as Array<Record<string, unknown>> | undefined;
  const inclusions = data.inclusions as string[] | undefined;
  const exclusions = data.exclusions as string[] | undefined;
  const faqs = data.faqs as Array<{ question: string; answer: string }> | undefined;
  const optionalActivities = data.optionalActivities as Array<Record<string, unknown>> | undefined;
  const destinationIds = data.destinationIds as string[] | undefined;

  const scalarFields: Record<string, unknown> = { ...data };
  for (const relKey of [
    'images',
    'itineraryItems',
    'highlights',
    'inclusions',
    'exclusions',
    'faqs',
    'optionalActivities',
    'destinationIds',
  ]) {
    delete scalarFields[relKey];
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (images) await tx.tourImage.deleteMany({ where: { tourId: id } });
    if (itineraryItems) await tx.tourItineraryItem.deleteMany({ where: { tourId: id } });
    if (highlights) await tx.tourHighlight.deleteMany({ where: { tourId: id } });
    if (inclusions) await tx.tourInclusion.deleteMany({ where: { tourId: id } });
    if (exclusions) await tx.tourExclusion.deleteMany({ where: { tourId: id } });
    if (faqs) await tx.tourFAQ.deleteMany({ where: { tourId: id } });
    if (optionalActivities) await tx.tourOptionalActivity.deleteMany({ where: { tourId: id } });
    if (destinationIds) await tx.destinationTour.deleteMany({ where: { tourId: id } });

    return tx.tour.update({
      where: { id },
      data: {
        ...(scalarFields as Prisma.TourUpdateInput),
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
        ...(itineraryItems
          ? {
              itineraryItems: {
                create: itineraryItems.map((item, i) => ({
                  timeLabel: item.timeLabel ? String(item.timeLabel) : null,
                  title: String(item.title),
                  location: item.location ? String(item.location) : null,
                  description: String(item.description),
                  tip: item.tip ? String(item.tip) : null,
                  sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : i,
                })),
              },
            }
          : {}),
        ...(highlights
          ? {
              highlights: {
                create: highlights.map((h, i) => ({
                  title: String(h.title),
                  subtitle: h.subtitle ? String(h.subtitle) : null,
                  description: String(h.description),
                  sortOrder: typeof h.sortOrder === 'number' ? h.sortOrder : i,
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
        ...(optionalActivities
          ? {
              optionalActivities: {
                create: optionalActivities.map((act, i) => ({
                  name: String(act.name),
                  description: String(act.description),
                  duration: act.duration ? String(act.duration) : null,
                  priceMinor: typeof act.priceMinor === 'number' ? act.priceMinor : null,
                  currency: (act.currency as 'USD' | 'LKR') || 'USD',
                  sortOrder: i,
                })),
              },
            }
          : {}),
        ...(destinationIds
          ? { destinations: { create: destinationIds.map((destinationId) => ({ destinationId })) } }
          : {}),
      },
      include: tourDetailInclude,
    });
  });

  await recordAuditLog({
    userId: actorId,
    action: 'TOUR_UPDATED',
    entityType: 'Tour',
    entityId: id,
  });

  return updated;
}

export async function toggleTourPublish(id: string, published: boolean, actorId: string) {
  await getTourByIdAdmin(id);
  const updated = await prisma.tour.update({
    where: { id },
    data: { published },
    select: { id: true, title: true, slug: true, published: true },
  });
  await recordAuditLog({
    userId: actorId,
    action: published ? 'TOUR_PUBLISHED' : 'TOUR_UNPUBLISHED',
    entityType: 'Tour',
    entityId: id,
  });
  return updated;
}

export async function deleteTour(id: string, actorId: string) {
  await getTourByIdAdmin(id);
  await prisma.tour.update({
    where: { id },
    data: { deletedAt: new Date(), published: false },
  });
  await recordAuditLog({
    userId: actorId,
    action: 'TOUR_DELETED',
    entityType: 'Tour',
    entityId: id,
  });
}
