# Ceylonix Drive — Backend REST API (`ceylonix-api`)

Production backend REST API for **CEYLONIX DRIVE – Sri Lanka Tours**, supporting both the Public Customer Website (`ceylonix-web`) and the Private Admin Operations Dashboard over one shared versioned Express.js API (`/api/v1`).

---

## 1. Architecture & Stack

- **Runtime & Framework**: Node.js, Express.js (`4.x`), strict TypeScript (`strict: true`)
- **Database & ORM**: PostgreSQL hosted on **Neon** (`DATABASE_URL` pooled + `DIRECT_URL` direct) with **Prisma ORM**
- **Object Storage**: **Cloudflare R2** via `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`
- **Validation**: **Zod** request body, query, and route-parameter validation
- **Security & Auth**:
  - Short-lived JWT access tokens + rotating refresh tokens stored in SHA-256 hashed DB families with reuse detection
  - `httpOnly` refresh cookie (`ceylonix_refresh_token`)
  - RBAC permissions (`SUPER_ADMIN`, `ADMINISTRATOR`, `BOOKING_MANAGER`, `CONTENT_MANAGER`)
  - `helmet`, origin-checked `cors`, `express-rate-limit` (login, public submissions, general API)
- **Observability & Docs**: Structured JSON logging via **Pino** + `X-Request-Id` correlation, **Swagger / OpenAPI 3.0.3** (`/api/docs`, `/api/docs.json`)
- **Testing**: **Vitest** + **Supertest**

### Directory Layout

```text
ceylonix-api/
├── prisma/
│   ├── schema.prisma              # Full normalized PostgreSQL schema
│   ├── migrations/                # SQL migration history (20261201000000_init)
│   └── seed.ts                    # Idempotent initial catalog, settings, & optional env-driven admin
├── scripts/
│   ├── create-admin.ts            # CLI tool to provision admin accounts securely
│   └── rewrite-aliases.mjs        # Rewrites @/ aliases in dist/ during production build
├── src/
│   ├── app.ts                     # Express application assembly & middleware
│   ├── server.ts                  # HTTP server & graceful shutdown
│   ├── config/                    # Env validation, Prisma client, CORS, Pino, R2, OpenAPI spec
│   ├── middleware/                # Authenticate, RBAC authorize, validate, rate limits, error handler
│   ├── shared/                    # Errors, permissions, response envelopes, pricing math, crypto
│   └── modules/                   # Modular domain routes/services/schemas
│       ├── analytics/
│       ├── audit/
│       ├── auth/
│       ├── bookings/
│       ├── calendar/
│       ├── cms/
│       ├── custom-tours/
│       ├── customers/
│       ├── destinations/
│       ├── drivers/
│       ├── media/
│       ├── notifications/
│       ├── packages/
│       ├── quotations/
│       ├── reviews/
│       ├── settings/
│       ├── tours/
│       ├── transfers/
│       ├── users/
│       └── vehicles/
└── tests/                         # Vitest + Supertest suite
```

---

## 2. Environment Setup

Copy `.env.example` to `.env` and populate your live credentials:

```bash
cp .env.example .env
```

Key environment variables:

| Variable | Description | Required |
|---|---|---|
| `NODE_ENV` | `development`, `test`, or `production` | Yes |
| `PORT` / `HOST` | Server bind address (defaults: `4000` / `127.0.0.1`) | Yes |
| `DATABASE_URL` | Neon pooled PostgreSQL connection string (`sslmode=require`) | Required in Prod / DB Ops |
| `DIRECT_URL` | Neon direct non-pooled PostgreSQL connection string for Prisma migrations | Required for Migrations |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins (e.g. `http://localhost:3000`) | Yes |
| `JWT_ACCESS_SECRET` | Strong 32+ char secret for access JWTs | Required in Prod |
| `JWT_REFRESH_SECRET` | Distinct strong 32+ char secret for refresh JWTs | Required in Prod |
| `COOKIE_SECURE` | `true` in HTTPS production environments, `false` for local HTTP | Yes |
| `R2_ACCOUNT_ID` | Cloudflare account ID | Required for Media Uploads |
| `R2_ACCESS_KEY_ID` | Cloudflare R2 S3 API access key | Required for Media Uploads |
| `R2_SECRET_ACCESS_KEY` | Cloudflare R2 S3 API secret key | Required for Media Uploads |
| `R2_BUCKET_NAME` | Target Cloudflare R2 bucket name | Required for Media Uploads |
| `R2_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` | Required for Media Uploads |
| `R2_PUBLIC_BASE_URL` | Public custom domain / `r2.dev` base URL for serving uploaded assets | Required for Media Uploads |
| `EMAIL_PROVIDER` / `EMAIL_API_KEY` | Optional outbound email provider config (logged as `PENDING_PROVIDER_CONFIG` when unset) | Optional |

---

## 3. Neon PostgreSQL, Migrations & Seeding

1. **Generate Prisma Client**:
   ```bash
   pnpm run prisma:generate
   ```

2. **Deploy Migrations to Neon PostgreSQL**:
   ```bash
   pnpm run prisma:migrate
   ```
   *(Ensure both `DATABASE_URL` and `DIRECT_URL` are set in `.env` with `?sslmode=require`.)*

3. **Seed Initial Catalog & Reference Data**:
   ```bash
   pnpm run prisma:seed
   ```
   Seed behavior notes:
   - Inserts 4 vehicle categories (`Executive Sedan`, `Luxury SUV`, `Tourist Mini-Van`, `Executive Coach`), 9 initial BIA airport transfer routes, 6 initial Sri Lanka destinations, FAQs, and public site settings.
   - All seeded transfer routes and unverified fares default strictly to `CUSTOM_QUOTE_ONLY` with `amountMinor: null`, `distanceKm: null`, and `estimatedDuration: null` until configured by staff.

4. **Provision an Admin Account**:
   ```bash
   pnpm run admin:create -- --email admin@ceylonixdrive.com --password StrongPassword1! --name "Ceylonix Super Admin" --role SUPER_ADMIN
   ```

---

## 4. Cloudflare R2 Direct Upload Flow

1. Configure CORS on your Cloudflare R2 bucket to allow `PUT` requests from your Admin Dashboard origin (`http://localhost:3000` and production domain) with `Content-Type` header allowed.
2. Admin UI calls `POST /api/v1/admin/media/presign` with `{ filename, contentType, fileSize, category }`.
   - Enforces image MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `image/avif`) and `<= 10 MB`.
   - Returns `{ uploadUrl, objectKey, publicUrl, expiresInSeconds, requiredHeaders }`.
3. Browser uploads binary file directly to `uploadUrl` using HTTP `PUT` with header `Content-Type`.
4. Admin UI calls `POST /api/v1/admin/media/complete` with `{ objectKey, originalFilename, contentType, fileSize, ... }`.
   - Backend verifies the uploaded object via R2 `HeadObjectCommand` and saves a `MediaAsset` row.

---

## 5. Response Envelopes & API Reference

Every endpoint returns a consistent JSON envelope:

- **Success**:
  ```json
  {
    "success": true,
    "message": "OK",
    "data": { ... },
    "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
  }
  ```
- **Error**:
  ```json
  {
    "success": false,
    "message": "Validation failed",
    "error": {
      "code": "VALIDATION_ERROR",
      "details": [{ "path": "travelDate", "message": "Required" }]
    }
  }
  ```

### Health & Documentation
- `GET /health` — Liveness probe (`status`, `timezone: Asia/Colombo`)
- `GET /ready` — Readiness probe checking Neon PostgreSQL connectivity & R2/Email config status
- `GET /api/docs` — Interactive Swagger UI
- `GET /api/docs.json` — Raw OpenAPI 3.0.3 JSON specification

### Authentication (`/api/v1/auth`)
- `POST /login`, `POST /refresh`, `POST /logout`, `POST /forgot-password`, `POST /reset-password`, `GET /me`

### Public Customer Endpoints (`/api/v1/public`)
- `GET /destinations`, `GET /destinations/:slug`
- `GET /tours`, `GET /tours/:slug`
- `GET /packages`, `GET /packages/:slug`
- `GET /transfers`, `GET /transfers/:slug`
- `GET /vehicles/categories` *(never leaks fleet registration identifiers)*
- `POST /bookings` *(supports `Idempotency-Key` header)*
- `POST /custom-tours`
- `GET /quotations/:token`, `POST /quotations/:token/respond` *(sanitized; strips internal costs/notes)*
- `GET /reviews`, `POST /reviews` *(queued as `PENDING`)*
- `GET /faqs`, `GET /site-content`, `GET /pages/:slug`, `POST /contact`

### Admin Dashboard Endpoints (`/api/v1/admin`)
- **Bookings**: `GET/POST /bookings`, `GET/PATCH /bookings/:id`, `PATCH /bookings/:id/status`, `POST /bookings/:id/notes`, `POST /bookings/:id/assign`, `POST /bookings/:id/quotations`
- **Custom Tours**: `GET /custom-tours`, `GET/PATCH /custom-tours/:id`, `PATCH /custom-tours/:id/status`, `POST /custom-tours/:id/notes`, `POST /custom-tours/:id/quotations`
- **Quotations**: `GET/POST /quotations`, `GET/PATCH /quotations/:id`, `POST /quotations/:id/send`
- **Catalog**: CRUD + publish toggles on `/destinations`, `/tours`, `/packages`, `/transfers`
- **Fleet & Drivers**: CRUD & availability updates on `/vehicles` and `/drivers`
- **CRM & Moderation**: `/customers`, `/reviews`, `/inquiries`
- **Media (R2)**: `GET /media`, `POST /media/presign`, `POST /media/complete`, `DELETE /media/:id`
- **Operations & CMS**: `/calendar`, `/analytics/{overview,bookings,revenue,popular-tours,quotations}`, `/cms/*`, `/settings`, `/settings/notifications`, `/users`

---

## 6. Running Locally & Verifying

```bash
# Development server (http://127.0.0.1:4000)
pnpm run dev

# Typecheck
pnpm run typecheck

# Unit & Supertest integration tests
pnpm test

# Production build & start
pnpm run build
pnpm start
```
