import crypto from 'crypto';

/**
 * Generates collision-resistant booking, quotation, and custom-tour references
 * formatted in Asia/Colombo year context (e.g. CD-2026-481920).
 */
export function generateReference(prefix: 'CD' | 'Q' | 'CR'): string {
  const year = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
  }).format(new Date());
  const code = crypto.randomInt(100000, 999999);
  return `${prefix}-${year}-${code}`;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const cleaned = phone.trim().replace(/\s+/g, ' ');
  return cleaned || null;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
