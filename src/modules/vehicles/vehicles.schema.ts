import { VehicleAvailability } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const vehicleListQuerySchema = paginationQuerySchema.extend({
  categoryId: z.string().uuid().optional(),
  availabilityStatus: z.nativeEnum(VehicleAvailability).optional(),
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const vehicleBodySchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  make: z.string().trim().min(2).max(80),
  model: z.string().trim().min(1).max(80),
  registrationIdentifier: z.string().trim().min(3).max(40),
  passengerCapacity: z.number().int().min(1).max(60),
  luggageCapacity: z.number().int().min(0).max(80),
  features: z.array(z.string().trim().min(1)).default([]),
  imageUrls: z.array(z.string().url()).default([]),
  availabilityStatus: z.nativeEnum(VehicleAvailability).default('AVAILABLE'),
  active: z.boolean().default(true),
});

export const updateVehicleSchema = vehicleBodySchema.partial();
export const vehicleIdParamSchema = z.object({ id: z.string().uuid() });
