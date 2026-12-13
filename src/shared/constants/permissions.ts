import { AdminRole, BookingStatus, QuotationStatus } from '@prisma/client';

export type Permission =
  | 'users:manage'
  | 'settings:manage'
  | 'analytics:view'
  | 'bookings:read'
  | 'bookings:write'
  | 'quotations:read'
  | 'quotations:write'
  | 'customers:read'
  | 'customers:write'
  | 'fleet:read'
  | 'fleet:write'
  | 'catalog:read'
  | 'catalog:write'
  | 'media:read'
  | 'media:write'
  | 'reviews:moderate'
  | 'cms:write';

export const ROLE_PERMISSIONS: Record<AdminRole, Permission[]> = {
  SUPER_ADMIN: [
    'users:manage',
    'settings:manage',
    'analytics:view',
    'bookings:read',
    'bookings:write',
    'quotations:read',
    'quotations:write',
    'customers:read',
    'customers:write',
    'fleet:read',
    'fleet:write',
    'catalog:read',
    'catalog:write',
    'media:read',
    'media:write',
    'reviews:moderate',
    'cms:write',
  ],
  ADMINISTRATOR: [
    'users:manage',
    'settings:manage',
    'analytics:view',
    'bookings:read',
    'bookings:write',
    'quotations:read',
    'quotations:write',
    'customers:read',
    'customers:write',
    'fleet:read',
    'fleet:write',
    'catalog:read',
    'catalog:write',
    'media:read',
    'media:write',
    'reviews:moderate',
    'cms:write',
  ],
  BOOKING_MANAGER: [
    'analytics:view',
    'bookings:read',
    'bookings:write',
    'quotations:read',
    'quotations:write',
    'customers:read',
    'customers:write',
    'fleet:read',
    'fleet:write',
    'catalog:read',
    'media:read',
    'reviews:moderate',
  ],
  CONTENT_MANAGER: [
    'catalog:read',
    'catalog:write',
    'media:read',
    'media:write',
    'reviews:moderate',
    'cms:write',
    'fleet:read',
  ],
};

export function hasPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/**
 * Controlled booking workflow transitions.
 */
export const BOOKING_STATUS_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  NEW_INQUIRY: ['REVIEWING', 'QUOTATION_SENT', 'CONFIRMED', 'CANCELLED', 'REJECTED'],
  REVIEWING: ['QUOTATION_SENT', 'AWAITING_CUSTOMER', 'CONFIRMED', 'CANCELLED', 'REJECTED'],
  QUOTATION_SENT: ['AWAITING_CUSTOMER', 'CONFIRMED', 'CANCELLED', 'REJECTED'],
  AWAITING_CUSTOMER: ['CONFIRMED', 'QUOTATION_SENT', 'CANCELLED', 'REJECTED'],
  CONFIRMED: ['PAID', 'COMPLETED', 'CANCELLED'],
  PAID: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

/**
 * Controlled quotation status transitions.
 */
export const QUOTATION_STATUS_TRANSITIONS: Record<QuotationStatus, QuotationStatus[]> = {
  DRAFT: ['SENT', 'EXPIRED'],
  SENT: ['VIEWED', 'ACCEPTED', 'REJECTED', 'EXPIRED'],
  VIEWED: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'SENT'],
  ACCEPTED: [],
  REJECTED: ['DRAFT'],
  EXPIRED: ['DRAFT'],
};
