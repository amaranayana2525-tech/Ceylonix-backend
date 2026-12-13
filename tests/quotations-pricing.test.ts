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
import { sha256, signAccessToken } from '@/shared/utils/crypto';
import { calculateQuotationTotals } from '@/shared/utils/pricing';

describe('Quotation Integer Pricing Math & Public Token Lifecycle', () => {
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

  it('calculates quotation totals accurately using integer minor units', () => {
    const result = calculateQuotationTotals({
      items: [
        { quantity: 2, unitAmountMinor: 15000 }, // 30000 ($300.00)
        { quantity: 1, unitAmountMinor: 5000 },  //  5000 ($50.00)
      ],
      discountPercentBasisPoints: 1000, // 10% = 3500
      taxRateBasisPoints: 500,          // 5% on 31500 = 1575
      additionalChargesMinor: 1000,     // $10.00
    });

    expect(result).toEqual({
      itemTotalsMinor: [30000, 5000],
      subtotalMinor: 35000,
      discountMinor: 3500,
      taxMinor: 1625,
      additionalChargesMinor: 1000,
      totalMinor: 34125,
    });
  });

  it('creates quotation with server-computed totals and hashes public token on send', async () => {
    const customerId = '55555555-5555-4555-8555-555555555555';
    const quotationId = '66666666-6666-4666-8666-666666666666';

    mockPrisma.user.findFirst.mockResolvedValue({
      id: adminId,
      email: 'manager@ceylonixdrive.com',
      role: 'BOOKING_MANAGER',
      status: 'ACTIVE',
      deletedAt: null,
    });
    mockPrisma.customer.findUnique.mockResolvedValueOnce({
      id: customerId,
      fullName: 'Sophia Lindqvist',
      email: 'sophia@example.com',
    });
    mockPrisma.quotation.create.mockImplementationOnce(async ({ data }) => ({
      id: quotationId,
      ...data,
      items: [],
      statusHistory: [],
    }));

    const createdRes = await request(app)
      .post('/api/v1/admin/quotations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId,
        currency: 'USD',
        items: [
          {
            itemType: 'TRANSPORT',
            description: '7-Day Private SUV & Chauffeur',
            quantity: 7,
            unitAmountMinor: 10000,
          },
        ],
        discountMinor: 5000,
        additionalChargesMinor: 2500,
        internalNotes: 'CONFIDENTIAL MARGIN 28%',
        internalCosts: { fuelEstimateMinor: 12000 },
      });

    expect(createdRes.status).toBe(201);
    expect(createdRes.body.data.subtotalMinor).toBe(70000);
    expect(createdRes.body.data.discountMinor).toBe(5000);
    expect(createdRes.body.data.totalMinor).toBe(67500);

    // Send quotation -> token hashed in DB, raw token returned to admin shareUrl
    mockPrisma.quotation.findUnique.mockResolvedValueOnce({
      id: quotationId,
      quotationReference: 'Q-2026-888888',
      customerId,
      bookingId: null,
      customTourRequestId: null,
      currency: 'USD',
      totalMinor: 67500,
      status: 'DRAFT',
      validUntil: null,
      customer: { id: customerId, fullName: 'Sophia Lindqvist', email: 'sophia@example.com' },
      items: [{ id: 'qi-1' }],
      booking: null,
      customTourRequest: null,
    });
    mockPrisma.quotation.update.mockImplementationOnce(async ({ data }) => ({
      id: quotationId,
      quotationReference: 'Q-2026-888888',
      status: data.status,
      totalMinor: 67500,
    }));

    const sentRes = await request(app)
      .post(`/api/v1/admin/quotations/${quotationId}/send`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expiryDays: 14 });

    expect(sentRes.status).toBe(200);
    const rawToken = sentRes.body.data.publicToken as string;
    expect(rawToken).toBeTypeOf('string');
    expect(mockPrisma.quotation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'SENT',
          publicAccessTokenHash: sha256(rawToken),
        }),
      })
    );
  });

  it('strips internalCosts/internalNotes on public quotation GET and transitions booking on ACCEPT', async () => {
    const rawToken = 'abcdef1234567890abcdef1234567890';
    const quotationId = '66666666-6666-4666-8666-666666666666';
    const bookingId = '77777777-7777-4777-8777-777777777777';

    const fullQuotationRow = {
      id: quotationId,
      quotationReference: 'Q-2026-777111',
      bookingId,
      customTourRequestId: null,
      createdById: adminId,
      title: 'Hill Country Escape',
      currency: 'USD',
      subtotalMinor: 50000,
      discountMinor: 0,
      taxMinor: 0,
      additionalChargesMinor: 0,
      totalMinor: 50000,
      status: 'SENT',
      customerNotes: 'Includes highway tolls',
      internalNotes: 'SECRET INTERNAL MARGIN',
      internalCosts: { driverAllowanceMinor: 9000 },
      publicAccessTokenHash: sha256(rawToken),
      publicTokenExpiresAt: new Date(Date.now() + 86_400_000),
      customer: { id: 'cust-1', fullName: 'Sophia Lindqvist', email: 'sophia@example.com', country: 'Sweden' },
      booking: { id: bookingId, bookingReference: 'CD-2026-100022', status: 'QUOTATION_SENT' },
      customTourRequest: null,
      items: [],
    };

    mockPrisma.quotation.findUnique.mockResolvedValueOnce(fullQuotationRow);
    mockPrisma.quotation.update.mockResolvedValueOnce({
      ...fullQuotationRow,
      status: 'VIEWED',
    });

    const viewRes = await request(app).get(`/api/v1/public/quotations/${rawToken}`);
    expect(viewRes.status).toBe(200);
    expect(viewRes.body.data.status).toBe('VIEWED');
    expect(viewRes.body.data.internalNotes).toBeUndefined();
    expect(viewRes.body.data.internalCosts).toBeUndefined();
    expect(viewRes.body.data.publicAccessTokenHash).toBeUndefined();

    // Accept quotation -> quotation ACCEPTED & linked booking CONFIRMED
    mockPrisma.quotation.findUnique.mockResolvedValueOnce({
      ...fullQuotationRow,
      status: 'VIEWED',
    });
    mockPrisma.quotation.update.mockResolvedValueOnce({
      ...fullQuotationRow,
      status: 'ACCEPTED',
    });

    const acceptRes = await request(app)
      .post(`/api/v1/public/quotations/${rawToken}/respond`)
      .send({ action: 'ACCEPT', reason: 'Looks great!' });

    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.status).toBe('ACCEPTED');
    expect(mockPrisma.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: bookingId },
        data: expect.objectContaining({ status: 'CONFIRMED' }),
      })
    );
  });
});
