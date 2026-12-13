import { Currency, QuotationItemType, QuotationStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const quotationItemInputSchema = z.object({
  itemType: z.nativeEnum(QuotationItemType).default('OTHER'),
  description: z.string().trim().min(1).max(500),
  quantity: z.number().int().min(1).max(1000).default(1),
  unitAmountMinor: z.number().int().min(0).max(100_000_000_00),
});

// Must remain a ZodObject (without top-level refine) so routes can call .partial({ customerId: true })
export const createQuotationSchema = z.object({
  customerId: z.string().uuid(),
  bookingId: z.string().uuid().optional(),
  customTourRequestId: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(200).optional(),
  currency: z.nativeEnum(Currency).default('USD'),
  items: z.array(quotationItemInputSchema).min(1, 'At least one quotation line item is required'),
  discountMinor: z.number().int().min(0).optional(),
  discountPercentBasisPoints: z.number().int().min(0).max(10000).optional(),
  taxRateBasisPoints: z.number().int().min(0).max(10000).optional(),
  taxMinorOverride: z.number().int().min(0).optional(),
  additionalChargesMinor: z.number().int().min(0).default(0),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'validUntil must be YYYY-MM-DD or ISO datetime')
    .optional(),
  customerNotes: z.string().trim().max(3000).optional(),
  paymentTerms: z.string().trim().max(3000).optional(),
  internalNotes: z.string().trim().max(3000).optional(),
  internalCosts: z.record(z.unknown()).optional(),
});

export const updateQuotationSchema = createQuotationSchema.partial();

export const sendQuotationSchema = z.object({
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'validUntil must be YYYY-MM-DD or ISO datetime')
    .optional(),
  expiryDays: z.number().int().min(1).max(90).default(14),
  message: z.string().trim().max(2000).optional(),
});

export const respondQuotationSchema = z.object({
  action: z.enum(['ACCEPT', 'REJECT']),
  reason: z.string().trim().max(1000).optional(),
});

export const adminQuotationQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.nativeEnum(QuotationStatus).optional(),
  customerId: z.string().uuid().optional(),
});

export const quotationIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const quotationTokenParamSchema = z.object({
  token: z.string().trim().min(16).max(200),
});
