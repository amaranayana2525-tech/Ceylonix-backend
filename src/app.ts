import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { corsOptions } from '@/config/cors';
import { checkDatabaseReadiness } from '@/config/database';
import { env } from '@/config/env';
import { isR2Configured } from '@/config/storage';
import { isEmailProviderConfigured } from '@/modules/notifications/notification.service';
import { openApiSpec } from '@/config/swagger';
import { errorHandler } from '@/middleware/error-handler';
import { notFoundHandler } from '@/middleware/not-found';
import { generalApiRateLimiter } from '@/middleware/rate-limit';
import { requestIdMiddleware, requestLogger } from '@/middleware/request-logger';
import { adminAnalyticsRouter } from '@/modules/analytics/analytics.routes';
import authRouter from '@/modules/auth/auth.routes';
import { adminBookingsRouter, publicBookingsRouter } from '@/modules/bookings/bookings.routes';
import { adminCalendarRouter } from '@/modules/calendar/calendar.routes';
import { adminCmsRouter, publicCmsRouter } from '@/modules/cms/cms.routes';
import {
  adminCustomToursRouter,
  publicCustomToursRouter,
} from '@/modules/custom-tours/custom-tours.routes';
import customersRouter from '@/modules/customers/customers.routes';
import {
  adminDestinationsRouter,
  publicDestinationsRouter,
} from '@/modules/destinations/destinations.routes';
import driversRouter from '@/modules/drivers/drivers.routes';
import { adminMediaRouter } from '@/modules/media/media.routes';
import {
  adminPackagesRouter,
  publicPackagesRouter,
} from '@/modules/packages/packages.routes';
import {
  adminQuotationsRouter,
  publicQuotationsRouter,
} from '@/modules/quotations/quotations.routes';
import { adminReviewsRouter, publicReviewsRouter } from '@/modules/reviews/reviews.routes';
import { adminSettingsRouter } from '@/modules/settings/settings.routes';
import { adminToursRouter, publicToursRouter } from '@/modules/tours/tours.routes';
import {
  adminTransfersRouter,
  publicTransfersRouter,
} from '@/modules/transfers/transfers.routes';
import usersRouter from '@/modules/users/users.routes';
import {
  adminVehiclesRouter,
  publicVehiclesRouter,
} from '@/modules/vehicles/vehicles.routes';
import { sendSuccess } from '@/shared/utils/response';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  // Request correlation ID & structured Pino HTTP logging
  app.use(requestIdMiddleware);
  if (env.NODE_ENV !== 'test') {
    app.use(requestLogger);
  }

  // Security headers (relaxed CSP only on /api/docs so Swagger UI renders cleanly)
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/docs')) {
      return helmet({ contentSecurityPolicy: false })(req, res, next);
    }
    return helmet()(req, res, next);
  });

  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // Liveness probe
  app.get('/health', (_req, res) => {
    return sendSuccess(
      res,
      {
        status: 'ok',
        service: 'ceylonix-api',
        timezone: env.BUSINESS_TIMEZONE,
        timestamp: new Date().toISOString(),
      },
      'Service is healthy'
    );
  });

  // Readiness probe (Neon PostgreSQL + optional subsystem status)
  app.get('/ready', async (_req, res) => {
    const db = await checkDatabaseReadiness();
    const status = {
      database: db.ok ? 'connected' : 'unavailable',
      databaseDetail: db.ok ? undefined : db.error,
      storageR2: isR2Configured() ? 'configured' : 'not_configured',
      emailProvider: isEmailProviderConfigured() ? 'configured' : 'pending_provider_config',
    };

    if (!db.ok) {
      return res.status(503).json({
        success: false,
        message: 'Service is not ready',
        error: {
          code: 'SERVICE_UNAVAILABLE',
          details: [status],
        },
      });
    }

    return sendSuccess(res, status, 'Service is ready');
  });

  // OpenAPI JSON & Interactive Swagger UI
  app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Mount API v1 routes
  const apiV1 = Router();
  apiV1.use(generalApiRateLimiter);

  // Authentication
  apiV1.use('/auth', authRouter);

  // Public Website APIs
  const publicRouter = Router();
  publicRouter.use('/destinations', publicDestinationsRouter);
  publicRouter.use('/tours', publicToursRouter);
  publicRouter.use('/packages', publicPackagesRouter);
  publicRouter.use('/transfers', publicTransfersRouter);
  publicRouter.use('/vehicles', publicVehiclesRouter);
  publicRouter.use('/bookings', publicBookingsRouter);
  publicRouter.use('/custom-tours', publicCustomToursRouter);
  publicRouter.use('/quotations', publicQuotationsRouter);
  publicRouter.use('/reviews', publicReviewsRouter);
  publicRouter.use('/', publicCmsRouter);
  apiV1.use('/public', publicRouter);

  // Private Admin Dashboard APIs
  const adminRouter = Router();
  adminRouter.use('/bookings', adminBookingsRouter);
  adminRouter.use('/quotations', adminQuotationsRouter);
  adminRouter.use('/custom-tours', adminCustomToursRouter);
  adminRouter.use('/tours', adminToursRouter);
  adminRouter.use('/packages', adminPackagesRouter);
  adminRouter.use('/transfers', adminTransfersRouter);
  adminRouter.use('/vehicles', adminVehiclesRouter);
  adminRouter.use('/drivers', driversRouter);
  adminRouter.use('/destinations', adminDestinationsRouter);
  adminRouter.use('/customers', customersRouter);
  adminRouter.use('/reviews', adminReviewsRouter);
  adminRouter.use('/media', adminMediaRouter);
  adminRouter.use('/settings', adminSettingsRouter);
  adminRouter.use('/calendar', adminCalendarRouter);
  adminRouter.use('/analytics', adminAnalyticsRouter);
  adminRouter.use('/users', usersRouter);
  adminRouter.use('/cms', adminCmsRouter);
  adminRouter.use('/', adminCmsRouter);
  apiV1.use('/admin', adminRouter);

  const prefix = env.API_PREFIX.startsWith('/') ? env.API_PREFIX : `/${env.API_PREFIX}`;
  app.use(prefix, apiV1);

  // Fallback handlers
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
