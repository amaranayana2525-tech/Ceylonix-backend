import { Router } from 'express';
import { authenticate } from '@/middleware/authenticate';
import { loginRateLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { asyncHandler } from '@/shared/utils/asyncHandler';
import * as authController from './auth.controller';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  resetPasswordSchema,
} from './auth.schema';

const router = Router();

router.post(
  '/login',
  loginRateLimiter,
  validate({ body: loginSchema }),
  asyncHandler(authController.login)
);
router.post(
  '/refresh',
  loginRateLimiter,
  validate({ body: refreshSchema }),
  asyncHandler(authController.refresh)
);
router.post('/logout', asyncHandler(authController.logout));
router.post(
  '/forgot-password',
  loginRateLimiter,
  validate({ body: forgotPasswordSchema }),
  asyncHandler(authController.forgotPassword)
);
router.post(
  '/reset-password',
  loginRateLimiter,
  validate({ body: resetPasswordSchema }),
  asyncHandler(authController.resetPassword)
);
router.get('/me', authenticate, asyncHandler(authController.me));

export default router;
