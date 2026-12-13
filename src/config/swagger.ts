import { env } from './env';

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Ceylonix Drive – Sri Lanka Tours API',
    version: '1.0.0',
    description:
      'Production REST API powering the Ceylonix Drive Public Website and Private Admin Operations Dashboard.',
    contact: {
      name: 'Ceylonix Drive Engineering',
      email: 'concierge@ceylonixdrive.com',
    },
  },
  servers: [
    {
      url: `http://${env.HOST === '0.0.0.0' ? 'localhost' : env.HOST}:${env.PORT}${env.API_PREFIX}`,
      description: 'API v1 Base URL',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'ceylonix_refresh_token',
      },
    },
    schemas: {
      SuccessEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'OK' },
          data: { nullable: true },
          meta: { type: 'object', nullable: true },
        },
      },
      ErrorEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string', example: 'Validation failed' },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              details: { type: 'array', items: { type: 'object' } },
            },
          },
        },
      },
    },
  },
  tags: [
    { name: 'Health', description: 'Liveness & Neon PostgreSQL readiness probes' },
    { name: 'Auth', description: 'Admin JWT + rotating refresh token authentication' },
    { name: 'Public Catalog', description: 'Destinations, Day Tours, Packages, Transfers, Vehicles' },
    { name: 'Public Submissions', description: 'Bookings, Custom Tours, Quotations, Reviews, Contact' },
    { name: 'Admin Operations', description: 'Protected bookings, dispatch, quotations, fleet & analytics' },
    { name: 'Media (R2)', description: 'Cloudflare R2 direct presigned upload workflow' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Service health probe',
        servers: [{ url: `http://${env.HOST === '0.0.0.0' ? 'localhost' : env.HOST}:${env.PORT}` }],
        responses: { '200': { description: 'Service healthy' } },
      },
    },
    '/ready': {
      get: {
        tags: ['Health'],
        summary: 'Readiness probe checking Neon PostgreSQL & R2 status',
        servers: [{ url: `http://${env.HOST === '0.0.0.0' ? 'localhost' : env.HOST}:${env.PORT}` }],
        responses: {
          '200': { description: 'Database ready' },
          '503': { description: 'Database unavailable or unconfigured' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Admin login with email and password',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', format: 'password' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Access token + httpOnly refresh cookie issued' } },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue new access token',
        responses: { '200': { description: 'Tokens rotated' } },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get authenticated admin profile & role permissions',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Authenticated user info' } },
      },
    },
    '/public/destinations': {
      get: { tags: ['Public Catalog'], summary: 'List published destinations', responses: { '200': { description: 'OK' } } },
    },
    '/public/tours': {
      get: { tags: ['Public Catalog'], summary: 'List published day tours', responses: { '200': { description: 'OK' } } },
    },
    '/public/packages': {
      get: { tags: ['Public Catalog'], summary: 'List published multi-day tour packages', responses: { '200': { description: 'OK' } } },
    },
    '/public/transfers': {
      get: { tags: ['Public Catalog'], summary: 'List published BIA airport transfer routes', responses: { '200': { description: 'OK' } } },
    },
    '/public/vehicles': {
      get: { tags: ['Public Catalog'], summary: 'List public fleet vehicle categories and vehicles (no license plates)', responses: { '200': { description: 'OK' } } },
    },
    '/public/bookings': {
      post: { tags: ['Public Submissions'], summary: 'Submit booking request (supports Idempotency-Key)', responses: { '201': { description: 'Booking created' } } },
    },
    '/public/custom-tours': {
      post: { tags: ['Public Submissions'], summary: 'Submit custom tour itinerary builder inquiry', responses: { '201': { description: 'Custom tour request created' } } },
    },
    '/public/quotations/{token}': {
      get: {
        tags: ['Public Submissions'],
        summary: 'Retrieve sanitized quotation via secure customer token',
        parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Sanitized quotation returned' }, '410': { description: 'Expired token' } },
      },
    },
    '/public/quotations/{token}/respond': {
      post: {
        tags: ['Public Submissions'],
        summary: 'Accept or reject a quotation via secure customer token',
        parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Response recorded' } },
      },
    },
    '/public/reviews': {
      get: { tags: ['Public Submissions'], summary: 'List approved reviews', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Public Submissions'], summary: 'Submit review into moderation queue', responses: { '201': { description: 'Queued as PENDING' } } },
    },
    '/public/contact': {
      post: { tags: ['Public Submissions'], summary: 'Submit general contact form message', responses: { '201': { description: 'Inquiry saved' } } },
    },
    '/admin/bookings': {
      get: { tags: ['Admin Operations'], security: [{ bearerAuth: [] }], summary: 'List bookings with filters', responses: { '200': { description: 'Paginated bookings' } } },
    },
    '/admin/quotations': {
      get: { tags: ['Admin Operations'], security: [{ bearerAuth: [] }], summary: 'List quotations', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Admin Operations'], security: [{ bearerAuth: [] }], summary: 'Create quotation with server-computed minor-unit totals', responses: { '201': { description: 'Quotation created' } } },
    },
    '/admin/quotations/{id}/send': {
      post: {
        tags: ['Admin Operations'],
        security: [{ bearerAuth: [] }],
        summary: 'Generate secure customer token and mark quotation SENT',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Quotation sent' } },
      },
    },
    '/admin/media/presign': {
      post: { tags: ['Media (R2)'], security: [{ bearerAuth: [] }], summary: 'Generate Cloudflare R2 presigned PUT URL (MIME + 10MB validated)', responses: { '200': { description: 'Presigned URL issued' } } },
    },
    '/admin/media/complete': {
      post: { tags: ['Media (R2)'], security: [{ bearerAuth: [] }], summary: 'Verify R2 upload via HeadObject and persist MediaAsset record', responses: { '201': { description: 'Asset recorded' } } },
    },
    '/admin/analytics/overview': {
      get: { tags: ['Admin Operations'], security: [{ bearerAuth: [] }], summary: 'Executive KPI overview metrics', responses: { '200': { description: 'OK' } } },
    },
  },
};
