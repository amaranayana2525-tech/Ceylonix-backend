import type { Request, Response } from 'express';
import { env } from '@/config/env';
import { UnauthorizedError } from '@/shared/errors/AppError';
import { sendSuccess } from '@/shared/utils/response';
import * as authService from './auth.service';

const cookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: (env.COOKIE_SECURE ? 'none' : 'lax') as 'none' | 'lax',
  path: '/',
};

export async function login(req: Request, res: Response) {
  const result = await authService.loginAdmin({
    email: req.body.email,
    password: req.body.password,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  res.cookie('ceylonix_access_token', result.accessToken, {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000,
  });
  res.cookie('ceylonix_refresh_token', result.refreshToken, {
    ...cookieOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  return sendSuccess(res, result, 'Authenticated successfully');
}

export async function refresh(req: Request, res: Response) {
  const token =
    req.body?.refreshToken ||
    (req.cookies?.ceylonix_refresh_token ? String(req.cookies.ceylonix_refresh_token) : '');

  if (!token) {
    throw new UnauthorizedError('Refresh token is missing');
  }

  const result = await authService.rotateRefreshToken({
    refreshToken: token,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  res.cookie('ceylonix_access_token', result.accessToken, {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000,
  });
  res.cookie('ceylonix_refresh_token', result.refreshToken, {
    ...cookieOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  return sendSuccess(res, result, 'Tokens refreshed successfully');
}

export async function logout(req: Request, res: Response) {
  const refreshToken =
    req.body?.refreshToken ||
    (req.cookies?.ceylonix_refresh_token ? String(req.cookies.ceylonix_refresh_token) : undefined);

  await authService.logoutAdmin({ refreshToken, userId: req.user?.id });

  res.clearCookie('ceylonix_access_token', cookieOptions);
  res.clearCookie('ceylonix_refresh_token', cookieOptions);

  return sendSuccess(res, { loggedOut: true }, 'Logged out successfully');
}

export async function forgotPassword(req: Request, res: Response) {
  await authService.requestPasswordReset(req.body.email);
  return sendSuccess(
    res,
    { accepted: true },
    'If an active account matches that email, password reset instructions have been queued.'
  );
}

export async function resetPassword(req: Request, res: Response) {
  await authService.resetPasswordWithToken(req.body.token, req.body.newPassword);
  return sendSuccess(res, { reset: true }, 'Password updated successfully');
}

export async function me(req: Request, res: Response) {
  const profile = await authService.getCurrentAdminProfile(req.user!.id);
  return sendSuccess(res, profile, 'Profile retrieved successfully');
}
