import { vi } from 'vitest';

const MODEL_NAMES = [
  'user',
  'refreshToken',
  'passwordResetToken',
  'auditLog',
  'customer',
  'destination',
  'destinationImage',
  'destinationTour',
  'tour',
  'tourImage',
  'tourItineraryItem',
  'tourInclusion',
  'tourExclusion',
  'tourHighlight',
  'tourFAQ',
  'tourOptionalActivity',
  'tourPackage',
  'packageDay',
  'packageDayActivity',
  'packageDestination',
  'packageImage',
  'packageInclusion',
  'packageExclusion',
  'packageFAQ',
  'vehicleCategory',
  'vehicle',
  'driver',
  'transferRoute',
  'transferRouteVehicle',
  'transferPricing',
  'booking',
  'bookingStatusHistory',
  'bookingNote',
  'bookingVehicleAssignment',
  'bookingDriverAssignment',
  'customTourRequest',
  'customTourDestination',
  'customTourInterest',
  'customTourNote',
  'quotation',
  'quotationItem',
  'quotationStatusHistory',
  'mediaAsset',
  'review',
  'fAQ',
  'pageContent',
  'siteSetting',
  'contactInquiry',
  'notification',
  'emailLog',
] as const;

const DELEGATE_METHODS = [
  'findMany',
  'findFirst',
  'findUnique',
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
  'count',
  'aggregate',
  'groupBy',
] as const;

type DelegateMock = Record<(typeof DELEGATE_METHODS)[number], ReturnType<typeof vi.fn>>;

function createDelegateMock(): DelegateMock {
  return {
    findMany: vi.fn().mockResolvedValue([]),
    findFirst: vi.fn().mockResolvedValue(null),
    findUnique: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({}),
    createMany: vi.fn().mockResolvedValue({ count: 0 }),
    update: vi.fn().mockResolvedValue({}),
    updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    upsert: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    count: vi.fn().mockResolvedValue(0),
    aggregate: vi.fn().mockResolvedValue({ _sum: {}, _count: { _all: 0 } }),
    groupBy: vi.fn().mockResolvedValue([]),
  };
}

export type MockPrismaClient = {
  [K in (typeof MODEL_NAMES)[number]]: DelegateMock;
} & {
  $transaction: ReturnType<typeof vi.fn>;
  $queryRaw: ReturnType<typeof vi.fn>;
  $disconnect: ReturnType<typeof vi.fn>;
};

export function createMockPrisma(): MockPrismaClient {
  const client: Record<string, unknown> = {};
  for (const model of MODEL_NAMES) {
    client[model] = createDelegateMock();
  }
  client.$queryRaw = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
  client.$disconnect = vi.fn().mockResolvedValue(undefined);
  client.$transaction = vi.fn(async (arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: unknown) => Promise<unknown>)(client);
    }
    if (Array.isArray(arg)) {
      return Promise.all(arg);
    }
    return arg;
  });
  return client as MockPrismaClient;
}

export const mockPrisma = createMockPrisma();
export const mockCheckDatabaseReadiness = vi
  .fn()
  .mockResolvedValue({ ok: true });

export function resetMockPrisma(): void {
  for (const model of MODEL_NAMES) {
    const delegate = mockPrisma[model];
    for (const method of DELEGATE_METHODS) {
      delegate[method].mockReset();
      if (method === 'findMany' || method === 'groupBy') {
        delegate[method].mockResolvedValue([]);
      } else if (method === 'count') {
        delegate[method].mockResolvedValue(0);
      } else if (method === 'createMany' || method === 'updateMany' || method === 'deleteMany') {
        delegate[method].mockResolvedValue({ count: 0 });
      } else if (method === 'aggregate') {
        delegate[method].mockResolvedValue({ _sum: {}, _count: { _all: 0 } });
      } else if (method === 'findFirst' || method === 'findUnique') {
        delegate[method].mockResolvedValue(null);
      } else {
        delegate[method].mockResolvedValue({});
      }
    }
  }
  mockPrisma.$queryRaw.mockReset().mockResolvedValue([{ '?column?': 1 }]);
  mockPrisma.$transaction.mockReset().mockImplementation(async (arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: unknown) => Promise<unknown>)(mockPrisma);
    }
    if (Array.isArray(arg)) {
      return Promise.all(arg);
    }
    return arg;
  });
  mockCheckDatabaseReadiness.mockReset().mockResolvedValue({ ok: true });
}
