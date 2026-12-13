import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mockCheckDatabaseReadiness,
  mockPrisma,
  resetMockPrisma,
} from './helpers/mockPrisma';

vi.mock('@/config/database', () => ({
  prisma: mockPrisma,
  checkDatabaseReadiness: mockCheckDatabaseReadiness,
  disconnectDatabase: vi.fn().mockResolvedValue(undefined),
}));

import { createApp } from '@/app';

describe('Health, Security & Error Envelope', () => {
  const app = createApp();

  beforeEach(() => {
    resetMockPrisma();
  });

  it('GET /health returns 200 with Asia/Colombo timezone and standard envelope', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body).toMatchObject({
      success: true,
      message: 'Service is healthy',
      data: {
        status: 'ok',
        service: 'ceylonix-api',
        timezone: 'Asia/Colombo',
      },
      meta: {},
    });
  });

  it('GET /ready returns 200 when database is ready and 503 when unavailable', async () => {
    mockCheckDatabaseReadiness.mockResolvedValueOnce({ ok: true });
    const okRes = await request(app).get('/ready');
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.database).toBe('connected');

    mockCheckDatabaseReadiness.mockResolvedValueOnce({
      ok: false,
      error: 'Database unreachable',
    });
    const downRes = await request(app).get('/ready');
    expect(downRes.status).toBe(503);
    expect(downRes.body).toMatchObject({
      success: false,
      error: { code: 'SERVICE_UNAVAILABLE' },
    });
  });

  it('returns standardized 404 envelope for unknown endpoints', async () => {
    const res = await request(app).get('/api/v1/nonexistent-endpoint');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      error: { code: 'NOT_FOUND', details: [] },
    });
  });

  it('rejects disallowed CORS origins without crashing', async () => {
    const res = await request(app)
      .get('/health')
      .set('Origin', 'https://malicious-site.example');

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      error: { code: 'CORS_FORBIDDEN' },
    });
  });

  it('responds to CORS preflight OPTIONS /api/v1/auth/login with valid headers', async () => {
    const res = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type, Authorization');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('exposes OpenAPI 3.0.3 JSON specification at /api/docs.json', async () => {
    const res = await request(app).get('/api/docs.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.info.title).toContain('Ceylonix Drive');
  });
});
