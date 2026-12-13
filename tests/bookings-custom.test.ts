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
import { signAccessToken } from '@/shared/utils/crypto';

describe('Public Bookings, Idempotency, Custom Tours & Workflow Transitions', () => {
  const app = createApp();
  const adminId = '11111111-1111-4111-8111-111111111111';
  const adminToken = signAccessToken({
    sub: adminId,
    email: 'manager@ceylonixdrive.com',
    role: 'BOOKING_MANAGER',
  });

  beforeEach(() => {
    resetMockPrisma();
  });

  it('creates public booking inquiry with CD reference and deduplicates Idempotency-Key', async () => {
    const payload = {
      serviceType: 'AIRPORT_TRANSFER',
      travelDate: '2027-02-15',
      pickupTime: '14:30',
      pickupLocation: 'Bandaranaike International Airport (CMB)',
      dropoffLocation: 'Galle Fort',
      adultCount: 2,
      childCount: 1,
      luggageCount: 3,
      flightNumber: 'UL504',
      currency: 'USD',
      customer: {
        fullName: 'Marcus Reid',
        email: 'marcus@example.com',
        phone: '+44 7700 900123',
        country: 'United Kingdom',
      },
    };

    mockPrisma.booking.findUnique.mockResolvedValueOnce(null);
    mockPrisma.customer.findUnique.mockResolvedValueOnce(null);
    mockPrisma.customer.create.mockResolvedValueOnce({
      id: 'cust-1',
      fullName: 'Marcus Reid',
      email: 'marcus@example.com',
    });
    mockPrisma.booking.create.mockResolvedValueOnce({
      id: 'book-1',
      bookingReference: 'CD-2027-123456',
      serviceType: 'AIRPORT_TRANSFER',
      status: 'NEW_INQUIRY',
      travelDate: '2027-02-15T00:00:00.000Z',
      currency: 'USD',
      createdAt: new Date().toISOString(),
    });

    const first = await request(app)
      .post('/api/v1/public/bookings')
      .set('Idempotency-Key', 'idem-key-001')
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.data.bookingReference).toBe('CD-2027-123456');
    expect(first.body.meta.deduplicated).toBe(false);

    // Second request with identical Idempotency-Key
    mockPrisma.booking.findUnique.mockResolvedValueOnce({
      id: 'book-1',
      bookingReference: 'CD-2027-123456',
      serviceType: 'AIRPORT_TRANSFER',
      status: 'NEW_INQUIRY',
      travelDate: '2027-02-15T00:00:00.000Z',
      currency: 'USD',
      createdAt: new Date().toISOString(),
    });

    const second = await request(app)
      .post('/api/v1/public/bookings')
      .set('Idempotency-Key', 'idem-key-001')
      .send(payload);

    expect(second.status).toBe(200);
    expect(second.body.meta.deduplicated).toBe(true);
    expect(mockPrisma.booking.create).toHaveBeenCalledTimes(1);
  });

  it('validates custom tour dates and creates CR-YYYY-XXXXXX inquiry', async () => {
    const badDates = await request(app).post('/api/v1/public/custom-tours').send({
      arrivalDate: '2027-03-10',
      departureDate: '2027-03-05',
      adults: 2,
      children: 0,
      destinations: ['Sigiriya', 'Ella'],
      interests: ['Culture'],
      customer: {
        fullName: 'Clara Moreau',
        email: 'clara@example.com',
        phone: '+33 612345678',
      },
    });
    expect(badDates.status).toBe(400);

    mockPrisma.customer.findUnique.mockResolvedValueOnce(null);
    mockPrisma.customer.create.mockResolvedValueOnce({
      id: 'cust-2',
      fullName: 'Clara Moreau',
      email: 'clara@example.com',
    });
    mockPrisma.customTourRequest.create.mockResolvedValueOnce({
      id: 'ct-1',
      reference: 'CR-2027-654321',
      arrivalDate: '2027-03-05T00:00:00.000Z',
      departureDate: '2027-03-12T00:00:00.000Z',
      numberOfDays: 8,
      status: 'NEW',
      createdAt: new Date().toISOString(),
    });

    const created = await request(app).post('/api/v1/public/custom-tours').send({
      arrivalDate: '2027-03-05',
      departureDate: '2027-03-12',
      adults: 2,
      children: 0,
      destinations: ['Sigiriya', 'Kandy', 'Ella'],
      interests: ['Heritage', 'Tea Trails'],
      customer: {
        fullName: 'Clara Moreau',
        email: 'clara@example.com',
        phone: '+33 612345678',
      },
    });

    expect(created.status).toBe(201);
    expect(created.body.data.reference).toBe('CR-2027-654321');
  });

  it('rejects invalid booking status transitions (409) and allows valid transitions', async () => {
    const bookingId = '44444444-4444-4444-8444-444444444444';

    mockPrisma.user.findFirst.mockResolvedValue({
      id: adminId,
      email: 'manager@ceylonixdrive.com',
      role: 'BOOKING_MANAGER',
      status: 'ACTIVE',
      deletedAt: null,
    });

    mockPrisma.booking.findFirst.mockResolvedValueOnce({
      id: bookingId,
      bookingReference: 'CD-2027-100001',
      status: 'COMPLETED',
      customer: { id: 'cust-1', fullName: 'Guest', email: 'guest@example.com' },
    });

    const invalid = await request(app)
      .patch(`/api/v1/admin/bookings/${bookingId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CONFIRMED', reason: 'Attempt rollback' });

    expect(invalid.status).toBe(409);
    expect(invalid.body.error.code).toBe('CONFLICT');

    mockPrisma.booking.findFirst.mockResolvedValueOnce({
      id: bookingId,
      bookingReference: 'CD-2027-100001',
      status: 'NEW_INQUIRY',
      customer: { id: 'cust-1', fullName: 'Guest', email: 'guest@example.com' },
    });
    mockPrisma.booking.update.mockResolvedValueOnce({
      id: bookingId,
      bookingReference: 'CD-2027-100001',
      status: 'CONFIRMED',
    });

    const valid = await request(app)
      .patch(`/api/v1/admin/bookings/${bookingId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CONFIRMED', reason: 'Deposit confirmed' });

    expect(valid.status).toBe(200);
    expect(valid.body.data.status).toBe('CONFIRMED');
  });
});
