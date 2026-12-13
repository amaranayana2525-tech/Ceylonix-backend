import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mockCheckDatabaseReadiness,
  mockPrisma,
  resetMockPrisma,
} from './helpers/mockPrisma';

vi.mock('@/config/database', () => ({
  prisma: mockPrisma,
  checkDatabaseReadiness: mockCheckDatabaseReadiness,
  disconnectDatabase: vi.fn().mockResolvedValue(undefined),
}));

import { createApp } from '@/app';

describe('Public Catalog & Privacy Boundaries', () => {
  const app = createApp();

  beforeEach(() => {
    resetMockPrisma();
  });

  it('GET /public/vehicles/categories exposes category info without vehicle registration plates', async () => {
    mockPrisma.vehicleCategory.findMany.mockResolvedValue([
      {
        id: 'cat-1',
        name: 'Executive Sedan',
        slug: 'executive-sedan',
        description: 'Comfortable private sedan',
        passengerCapacity: 3,
        luggageCapacity: 2,
        features: ['A/C', 'Wi-Fi'],
        imageUrl: null,
        displayOrder: 1,
      },
    ]);

    const res = await request(app).get('/api/v1/public/vehicles/categories');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain('registrationIdentifier');
    expect(mockPrisma.vehicleCategory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { active: true },
      })
    );
  });

  it('GET /public/tours queries only published non-deleted tours', async () => {
    mockPrisma.tour.findMany.mockResolvedValue([]);
    mockPrisma.tour.count.mockResolvedValue(0);

    const res = await request(app).get('/api/v1/public/tours?page=1&limit=10');
    expect(res.status).toBe(200);
    expect(res.body.meta.pagination).toMatchObject({ page: 1, limit: 10, total: 0 });
    expect(mockPrisma.tour.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          published: true,
          deletedAt: null,
        }),
      })
    );
  });

  it('POST /public/reviews forces PENDING moderation and unfeatured status', async () => {
    mockPrisma.review.create.mockResolvedValue({
      id: 'rev-1',
      reviewerName: 'Elena Vance',
      reviewerCountry: 'Germany',
      rating: 5,
      reviewText: 'Superb chauffeur and spotless vehicle across the Cultural Triangle.',
      moderationStatus: 'PENDING',
      createdAt: new Date().toISOString(),
    });

    const res = await request(app).post('/api/v1/public/reviews').send({
      reviewerName: 'Elena Vance',
      reviewerCountry: 'Germany',
      rating: 5,
      reviewText: 'Superb chauffeur and spotless vehicle across the Cultural Triangle.',
      moderationStatus: 'APPROVED',
      featured: true,
    });

    expect(res.status).toBe(201);
    expect(mockPrisma.review.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          moderationStatus: 'PENDING',
          featured: false,
        }),
      })
    );
  });

  it('GET /public/reviews only queries APPROVED reviews', async () => {
    mockPrisma.review.findMany.mockResolvedValue([]);
    mockPrisma.review.count.mockResolvedValue(0);

    const res = await request(app).get('/api/v1/public/reviews');
    expect(res.status).toBe(200);
    expect(mockPrisma.review.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ moderationStatus: 'APPROVED' }),
      })
    );
  });
});
