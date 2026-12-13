import { Prisma } from '@prisma/client';
import { prisma } from '@/config/database';
import { ConflictError, NotFoundError } from '@/shared/errors/AppError';
import { getSkipTake } from '@/shared/utils/pagination';
import { slugify } from '@/shared/utils/reference';
import { recordAuditLog } from '@/modules/audit/audit.service';

export async function listDestinations(
  query: { page: number; limit: number; search?: string; region?: string; published?: boolean },
  isPublic: boolean
) {
  const where: Prisma.DestinationWhereInput = {
    deletedAt: null,
    ...(isPublic ? { published: true } : query.published !== undefined ? { published: query.published } : {}),
    ...(query.region ? { region: { equals: query.region, mode: 'insensitive' } } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { shortDescription: { contains: query.search, mode: 'insensitive' } },
            { region: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.destination.findMany({
      where,
      include: { images: { orderBy: { displayOrder: 'asc' } } },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      ...getSkipTake(query.page, query.limit),
    }),
    prisma.destination.count({ where }),
  ]);

  return { items, total };
}

export async function getDestinationBySlugPublic(slug: string) {
  const dest = await prisma.destination.findFirst({
    where: { slug, published: true, deletedAt: null },
    include: {
      images: { orderBy: { displayOrder: 'asc' } },
      tours: {
        where: { tour: { published: true, deletedAt: null } },
        include: {
          tour: {
            select: {
              id: true,
              title: true,
              slug: true,
              category: true,
              shortDescription: true,
              duration: true,
              coverImageUrl: true,
              pricingType: true,
              currency: true,
              basePriceMinor: true,
            },
          },
        },
      },
    },
  });

  if (!dest) throw new NotFoundError('Destination not found');
  return dest;
}

export async function getDestinationByIdAdmin(id: string) {
  const dest = await prisma.destination.findFirst({
    where: { id, deletedAt: null },
    include: { images: { orderBy: { displayOrder: 'asc' } } },
  });
  if (!dest) throw new NotFoundError('Destination not found');
  return dest;
}

export async function createDestination(
  data: {
    name: string;
    slug?: string;
    region: string;
    shortDescription: string;
    description: string;
    coverImageUrl?: string | null;
    attractions?: Record<string, unknown>[];
    latitude?: number | null;
    longitude?: number | null;
    bestTimeToVisit?: string | null;
    driveFromColombo?: string | null;
    seoTitle?: string | null;
    seoDescription?: string | null;
    published?: boolean;
    displayOrder?: number;
    images?: Array<{ url: string; altText?: string; displayOrder?: number }>;
  },
  actorId: string
) {
  const slug = slugify(data.slug || data.name);
  const existing = await prisma.destination.findUnique({ where: { slug } });
  if (existing && !existing.deletedAt) {
    throw new ConflictError(`Destination slug "${slug}" already exists`);
  }

  const created = await prisma.destination.create({
    data: {
      name: data.name,
      slug,
      region: data.region,
      shortDescription: data.shortDescription,
      description: data.description,
      coverImageUrl: data.coverImageUrl,
      attractions: data.attractions as Prisma.InputJsonValue | undefined,
      latitude: data.latitude,
      longitude: data.longitude,
      bestTimeToVisit: data.bestTimeToVisit,
      driveFromColombo: data.driveFromColombo,
      seoTitle: data.seoTitle,
      seoDescription: data.seoDescription,
      published: data.published ?? false,
      displayOrder: data.displayOrder ?? 0,
      images: data.images
        ? {
            create: data.images.map((img, i) => ({
              url: img.url,
              altText: img.altText,
              displayOrder: img.displayOrder ?? i,
            })),
          }
        : undefined,
    },
    include: { images: { orderBy: { displayOrder: 'asc' } } },
  });

  await recordAuditLog({
    userId: actorId,
    action: 'DESTINATION_CREATED',
    entityType: 'Destination',
    entityId: created.id,
  });

  return created;
}

export async function updateDestination(
  id: string,
  data: Record<string, unknown>,
  actorId: string
) {
  await getDestinationByIdAdmin(id);
  const images = data.images as Array<{ url: string; altText?: string; displayOrder?: number }> | undefined;
  const rest = { ...data };
  delete rest.images;

  const updated = await prisma.$transaction(async (tx) => {
    if (images) {
      await tx.destinationImage.deleteMany({ where: { destinationId: id } });
    }
    return tx.destination.update({
      where: { id },
      data: {
        ...(rest as Prisma.DestinationUpdateInput),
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
      },
      include: { images: { orderBy: { displayOrder: 'asc' } } },
    });
  });

  await recordAuditLog({
    userId: actorId,
    action: 'DESTINATION_UPDATED',
    entityType: 'Destination',
    entityId: id,
  });

  return updated;
}

export async function deleteDestination(id: string, actorId: string) {
  await getDestinationByIdAdmin(id);
  await prisma.destination.update({
    where: { id },
    data: { deletedAt: new Date(), published: false },
  });
  await recordAuditLog({
    userId: actorId,
    action: 'DESTINATION_DELETED',
    entityType: 'Destination',
    entityId: id,
  });
}
