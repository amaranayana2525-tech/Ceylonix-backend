import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mockCheckDatabaseReadiness,
  mockPrisma,
  resetMockPrisma,
} from './helpers/mockPrisma';

const mockIsR2Configured = vi.fn().mockReturnValue(true);
const mockR2Send = vi.fn().mockResolvedValue({ ContentLength: 102400 });
const mockGetSignedUrl = vi
  .fn()
  .mockResolvedValue('https://r2-presigned.example.com/upload-target');

vi.mock('@/config/database', () => ({
  prisma: mockPrisma,
  checkDatabaseReadiness: mockCheckDatabaseReadiness,
  disconnectDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/config/storage', () => ({
  isR2Configured: () => mockIsR2Configured(),
  getR2Client: () => ({ send: mockR2Send }),
}));

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: unknown[]) => mockGetSignedUrl(...args),
}));

import { createApp } from '@/app';
import { signAccessToken } from '@/shared/utils/crypto';

describe('Cloudflare R2 Media Upload Workflow & Validation', () => {
  const app = createApp();
  const contentId = '88888888-8888-4888-8888-888888888888';
  const contentToken = signAccessToken({
    sub: contentId,
    email: 'content@ceylonixdrive.com',
    role: 'CONTENT_MANAGER',
  });

  beforeEach(() => {
    resetMockPrisma();
    mockIsR2Configured.mockReset().mockReturnValue(true);
    mockR2Send.mockReset().mockResolvedValue({ ContentLength: 102400 });
    mockGetSignedUrl
      .mockReset()
      .mockResolvedValue('https://r2-presigned.example.com/upload-target');

    mockPrisma.user.findFirst.mockResolvedValue({
      id: contentId,
      email: 'content@ceylonixdrive.com',
      role: 'CONTENT_MANAGER',
      status: 'ACTIVE',
      deletedAt: null,
    });
  });

  it('rejects disallowed MIME types and files exceeding 10MB with 422', async () => {
    const badMime = await request(app)
      .post('/api/v1/admin/media/presign')
      .set('Authorization', `Bearer ${contentToken}`)
      .send({
        filename: 'payload.svg',
        contentType: 'image/svg+xml',
        fileSize: 2048,
        category: 'TOURS',
      });

    expect(badMime.status).toBe(422);
    expect(badMime.body.error.code).toBe('VALIDATION_ERROR');

    const tooLarge = await request(app)
      .post('/api/v1/admin/media/presign')
      .set('Authorization', `Bearer ${contentToken}`)
      .send({
        filename: 'huge.jpg',
        contentType: 'image/jpeg',
        fileSize: 15 * 1024 * 1024,
        category: 'TOURS',
      });

    expect(tooLarge.status).toBe(422);
    expect(tooLarge.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 503 STORAGE_NOT_CONFIGURED when R2 credentials are unset', async () => {
    mockIsR2Configured.mockReturnValueOnce(false);

    const res = await request(app)
      .post('/api/v1/admin/media/presign')
      .set('Authorization', `Bearer ${contentToken}`)
      .send({
        filename: 'sigiriya.webp',
        contentType: 'image/webp',
        fileSize: 102400,
        category: 'DESTINATIONS',
      });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('STORAGE_NOT_CONFIGURED');
  });

  it('issues presigned R2 URL and persists MediaAsset after HeadObject check', async () => {
    const presignRes = await request(app)
      .post('/api/v1/admin/media/presign')
      .set('Authorization', `Bearer ${contentToken}`)
      .send({
        filename: 'ella-train.webp',
        contentType: 'image/webp',
        fileSize: 102400,
        category: 'DESTINATIONS',
      });

    expect(presignRes.status).toBe(200);
    expect(presignRes.body.data.uploadUrl).toContain('r2-presigned');
    expect(presignRes.body.data.objectKey).toMatch(/^destinations\/\d{4}\/\d{2}\/.+-ella-train\.webp$/);

    mockPrisma.mediaAsset.findUnique.mockResolvedValueOnce(null);
    mockPrisma.mediaAsset.create.mockImplementationOnce(async ({ data }) => ({
      id: '99999999-9999-4999-8999-999999999999',
      ...data,
    }));

    const completeRes = await request(app)
      .post('/api/v1/admin/media/complete')
      .set('Authorization', `Bearer ${contentToken}`)
      .send({
        objectKey: presignRes.body.data.objectKey,
        originalFilename: 'ella-train.webp',
        contentType: 'image/webp',
        fileSize: 102400,
        width: 1920,
        height: 1080,
        altText: 'Nine Arch Bridge Ella',
        category: 'DESTINATIONS',
      });

    expect(completeRes.status).toBe(201);
    expect(mockR2Send).toHaveBeenCalledTimes(1);
    expect(completeRes.body.data.objectKey).toBe(presignRes.body.data.objectKey);
  });

  it('blocks deletion with 409 MEDIA_IN_USE when asset URL is referenced by catalog items', async () => {
    const assetId = '99999999-9999-4999-8999-999999999999';
    mockPrisma.mediaAsset.findUnique.mockResolvedValueOnce({
      id: assetId,
      objectKey: 'destinations/2026/12/ella.webp',
      publicUrl: 'https://cdn.example.com/destinations/2026/12/ella.webp',
    });
    mockPrisma.destination.count.mockResolvedValueOnce(1);

    const res = await request(app)
      .delete(`/api/v1/admin/media/${assetId}`)
      .set('Authorization', `Bearer ${contentToken}`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('MEDIA_IN_USE');
    expect(mockPrisma.mediaAsset.delete).not.toHaveBeenCalled();
  });

  it('uploads binary image directly through API to R2 and persists MediaAsset', async () => {
    mockPrisma.mediaAsset.create.mockImplementationOnce(async ({ data }) => ({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ...data,
    }));

    const payload = Buffer.from('fake-webp-bytes');
    const res = await request(app)
      .post('/api/v1/admin/media/upload?filename=hero.webp&category=HOMEPAGE&altText=Hero%20Photo')
      .set('Authorization', `Bearer ${contentToken}`)
      .set('Content-Type', 'image/webp')
      .send(payload);

    expect(res.status).toBe(201);
    expect(mockR2Send).toHaveBeenCalledTimes(1);
    expect(res.body.data.originalFilename).toBe('hero.webp');
    expect(res.body.data.fileSize).toBe(payload.length);
    expect(res.body.data.objectKey).toMatch(/^homepage\/\d{4}\/\d{2}\/.+-hero\.webp$/);
  });

  it('rejects disallowed MIME type on direct upload with 422 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/admin/media/upload?filename=vector.svg&category=HOMEPAGE')
      .set('Authorization', `Bearer ${contentToken}`)
      .set('Content-Type', 'image/svg+xml')
      .send('<svg></svg>');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(mockR2Send).not.toHaveBeenCalled();
  });

  it('maps R2 AccessDenied on direct upload to 403 R2_ACCESS_DENIED', async () => {
    mockR2Send.mockRejectedValueOnce(
      Object.assign(new Error('Access Denied'), {
        name: 'AccessDenied',
        $metadata: { httpStatusCode: 403 },
      })
    );

    const res = await request(app)
      .post('/api/v1/admin/media/upload?filename=driver.jpg&category=HOMEPAGE')
      .set('Authorization', `Bearer ${contentToken}`)
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from('fake-jpeg-bytes'));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('R2_ACCESS_DENIED');
    expect(res.body.message).toContain('Object Read & Write');
  });
});
