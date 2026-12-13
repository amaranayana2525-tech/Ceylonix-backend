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
import { hashPassword, sha256, signAccessToken, signRefreshToken } from '@/shared/utils/crypto';

describe('Authentication, Refresh Token Rotation & RBAC', () => {
  const app = createApp();
  const userId = '11111111-1111-4111-8111-111111111111';

  beforeEach(() => {
    resetMockPrisma();
  });

  it('logs in valid admin user, sets httpOnly cookie, and returns access token', async () => {
    const passwordHash = await hashPassword('StrongPass123!');
    mockPrisma.user.findFirst.mockResolvedValue({
      id: userId,
      fullName: 'Super Admin',
      email: 'admin@ceylonixdrive.com',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      passwordHash,
      deletedAt: null,
    });
    mockPrisma.refreshToken.create.mockResolvedValue({ id: 'rt-1' });
    mockPrisma.user.update.mockResolvedValue({ id: userId });

    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@ceylonixdrive.com',
      password: 'StrongPass123!',
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toBeTypeOf('string');
    expect(res.body.data.user.email).toBe('admin@ceylonixdrive.com');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    const cookies = res.headers['set-cookie'] as unknown as string[] | undefined;
    expect(cookies?.some((c) => c.includes('ceylonix_refresh_token=') && c.includes('HttpOnly'))).toBe(
      true
    );
  });

  it('rejects wrong password with 401 UNAUTHORIZED', async () => {
    const passwordHash = await hashPassword('CorrectPass123!');
    mockPrisma.user.findFirst.mockResolvedValue({
      id: userId,
      fullName: 'Super Admin',
      email: 'admin@ceylonixdrive.com',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      passwordHash,
      deletedAt: null,
    });

    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@ceylonixdrive.com',
      password: 'WrongPassword1',
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('protects /auth/me and resolves current admin with valid Bearer token', async () => {
    const unauth = await request(app).get('/api/v1/auth/me');
    expect(unauth.status).toBe(401);

    const token = signAccessToken({
      sub: userId,
      email: 'admin@ceylonixdrive.com',
      role: 'SUPER_ADMIN',
    });

    mockPrisma.user.findFirst.mockResolvedValue({
      id: userId,
      fullName: 'Super Admin',
      email: 'admin@ceylonixdrive.com',
      phone: null,
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    });

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.email).toBe('admin@ceylonixdrive.com');
    expect(meRes.body.data.role).toBe('SUPER_ADMIN');
    expect(meRes.body.data.status).toBe('ACTIVE');
  });

  it('rotates valid refresh token and revokes token family on replay detection', async () => {
    const familyId = '22222222-2222-4222-8222-222222222222';
    const rawRefresh = signRefreshToken({
      sub: userId,
      familyId,
      jti: 'jti-1',
    });

    mockPrisma.refreshToken.findUnique.mockResolvedValueOnce({
      id: 'rt-db-1',
      userId,
      tokenHash: sha256(rawRefresh),
      familyId,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: userId,
        fullName: 'Super Admin',
        email: 'admin@ceylonixdrive.com',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        deletedAt: null,
      },
    });

    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rawRefresh });

    expect(rotated.status).toBe(200);
    expect(rotated.body.data.accessToken).toBeTypeOf('string');
    expect(rotated.body.data.refreshToken).not.toBe(rawRefresh);

    // Replay the already-revoked token -> family revocation + 401
    mockPrisma.refreshToken.findUnique.mockResolvedValueOnce({
      id: 'rt-db-1',
      userId,
      tokenHash: sha256(rawRefresh),
      familyId,
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: userId,
        fullName: 'Super Admin',
        email: 'admin@ceylonixdrive.com',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        deletedAt: null,
      },
    });

    const replayed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rawRefresh });

    expect(replayed.status).toBe(401);
    expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { familyId, revokedAt: null },
      })
    );
  });

  it('enforces RBAC: denies CONTENT_MANAGER on /admin/users with 403 and allows SUPER_ADMIN', async () => {
    const contentToken = signAccessToken({
      sub: '33333333-3333-4333-8333-333333333333',
      email: 'editor@ceylonixdrive.com',
      role: 'CONTENT_MANAGER',
    });

    mockPrisma.user.findFirst.mockResolvedValue({
      id: '33333333-3333-4333-8333-333333333333',
      email: 'editor@ceylonixdrive.com',
      role: 'CONTENT_MANAGER',
      status: 'ACTIVE',
      deletedAt: null,
    });

    const denied = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${contentToken}`);

    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    const superToken = signAccessToken({
      sub: userId,
      email: 'admin@ceylonixdrive.com',
      role: 'SUPER_ADMIN',
    });
    mockPrisma.user.findFirst.mockResolvedValue({
      id: userId,
      email: 'admin@ceylonixdrive.com',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      deletedAt: null,
    });
    mockPrisma.user.findMany.mockResolvedValue([]);
    mockPrisma.user.count.mockResolvedValue(0);

    const allowed = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superToken}`);

    expect(allowed.status).toBe(200);
  });
});
