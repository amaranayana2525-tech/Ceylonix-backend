import { BadRequestError } from '@/shared/errors/AppError';

export interface QuotationItemInput {
  quantity: number;
  unitAmountMinor: number;
}

export interface QuotationCalculationInput {
  items: QuotationItemInput[];
  discountMinor?: number;
  discountPercentBasisPoints?: number;
  taxRateBasisPoints?: number;
  taxMinorOverride?: number;
  additionalChargesMinor?: number;
}

export interface QuotationCalculationResult {
  itemTotalsMinor: number[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  additionalChargesMinor: number;
  totalMinor: number;
}

/**
 * Pure integer minor-unit quotation calculator.
 * Never uses floating-point arithmetic for financial totals.
 * 1 USD = 100 minor units (cents); 1 LKR = 100 minor units (cents).
 */
export function calculateQuotationTotals(
  input: QuotationCalculationInput
): QuotationCalculationResult {
  const itemTotalsMinor = input.items.map((item) => {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new BadRequestError('Quotation item quantity must be a positive integer');
    }
    if (!Number.isInteger(item.unitAmountMinor) || item.unitAmountMinor < 0) {
      throw new BadRequestError('Quotation unitAmountMinor must be a non-negative integer');
    }
    return item.quantity * item.unitAmountMinor;
  });

  const subtotalMinor = itemTotalsMinor.reduce((sum, val) => sum + val, 0);

  let discountMinor = input.discountMinor ?? 0;
  if (
    input.discountMinor === undefined &&
    input.discountPercentBasisPoints !== undefined &&
    input.discountPercentBasisPoints > 0
  ) {
    discountMinor = Math.round((subtotalMinor * input.discountPercentBasisPoints) / 10000);
  }

  if (!Number.isInteger(discountMinor) || discountMinor < 0) {
    throw new BadRequestError('Discount minor amount must be a non-negative integer');
  }
  if (discountMinor > subtotalMinor) {
    discountMinor = subtotalMinor;
  }

  const discountedSubtotal = subtotalMinor - discountMinor;
  const additionalChargesMinor = input.additionalChargesMinor ?? 0;
  if (!Number.isInteger(additionalChargesMinor) || additionalChargesMinor < 0) {
    throw new BadRequestError('Additional charges must be a non-negative integer');
  }

  const taxRateBasisPoints = input.taxRateBasisPoints ?? 0;
  if (!Number.isInteger(taxRateBasisPoints) || taxRateBasisPoints < 0) {
    throw new BadRequestError('Tax rate basis points must be a non-negative integer');
  }

  const taxMinor =
    input.taxMinorOverride !== undefined
      ? input.taxMinorOverride
      : Math.round(((discountedSubtotal + additionalChargesMinor) * taxRateBasisPoints) / 10000);

  if (!Number.isInteger(taxMinor) || taxMinor < 0) {
    throw new BadRequestError('Tax minor amount must be a non-negative integer');
  }

  const totalMinor = discountedSubtotal + additionalChargesMinor + taxMinor;

  return {
    itemTotalsMinor,
    subtotalMinor,
    discountMinor,
    taxMinor,
    additionalChargesMinor,
    totalMinor,
  };
}
