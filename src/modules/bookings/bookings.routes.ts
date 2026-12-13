import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { requirePermission } from '@/middleware/authorize';
import { publicSubmissionRateLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response';
import * as bookingsService from './bookings.service';
import {
  addBookingNoteSchema,
  adminBookingQuerySchema,
  assignBookingResourcesSchema,
  bookingIdParamSchema,
  publicBookingSchema,
  updateBookingSchema,
  updateBookingStatusSchema,
} from './bookings.schema';

export const publicBookingsRouter = Router();

publicBookingsRouter.post(
  '/',
  publicSubmissionRateLimiter,
  validate({ body: publicBookingSchema }),
  asyncHandler(async (req, res) => {
    const headerKey = req.header('Idempotency-Key');
    const result = await bookingsService.submitPublicBooking(req.body, headerKey);
    const status = result.deduplicated ? 200 : 201;
    return res.status(status).json({
      success: true,
      message: result.deduplicated
        ? 'Duplicate request detected; returning existing booking inquiry'
        : 'Booking request submitted successfully',
      data: result.booking,
      meta: { deduplicated: result.deduplicated },
    });
  })
);

export const adminBookingsRouter = Router();

adminBookingsRouter.use(authenticate);

adminBookingsRouter.get(
  '/',
  requirePermission('bookings:read'),
  validate({ query: adminBookingQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      status?: never;
      serviceType?: never;
      from?: string;
      to?: string;
    };
    const { items, total } = await bookingsService.listBookingsAdmin(query);
    return sendPaginated(res, items, query.page, query.limit, total);
  })
);

adminBookingsRouter.get(
  '/:id',
  requirePermission('bookings:read'),
  validate({ params: bookingIdParamSchema }),
  asyncHandler(async (req, res) => {
    const booking = await bookingsService.getBookingByIdAdmin(String(req.params.id));
    return sendSuccess(res, booking);
  })
);

adminBookingsRouter.patch(
  '/:id',
  requirePermission('bookings:write'),
  validate({ params: bookingIdParamSchema, body: updateBookingSchema }),
  asyncHandler(async (req, res) => {
    const updated = await bookingsService.updateBookingAdmin(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Booking updated successfully');
  })
);

adminBookingsRouter.patch(
  '/:id/status',
  requirePermission('bookings:write'),
  validate({ params: bookingIdParamSchema, body: updateBookingStatusSchema }),
  asyncHandler(async (req, res) => {
    const updated = await bookingsService.transitionBookingStatus(
      String(req.params.id),
      req.body.status,
      req.body.reason,
      req.user!.id
    );
    return sendSuccess(res, updated, 'Booking status updated successfully');
  })
);

adminBookingsRouter.post(
  '/:id/notes',
  requirePermission('bookings:write'),
  validate({ params: bookingIdParamSchema, body: addBookingNoteSchema }),
  asyncHandler(async (req, res) => {
    const note = await bookingsService.addBookingNote(
      String(req.params.id),
      req.body.note,
      req.user!.id
    );
    return sendCreated(res, note, 'Internal note added successfully');
  })
);

adminBookingsRouter.post(
  '/:id/assignments',
  requirePermission('bookings:write'),
  validate({ params: bookingIdParamSchema, body: assignBookingResourcesSchema }),
  asyncHandler(async (req, res) => {
    const assignment = await bookingsService.assignResourcesToBooking(
      String(req.params.id),
      req.body,
      req.user!.id
    );
    return sendCreated(res, assignment, 'Vehicle/driver assignment recorded');
  })
);
