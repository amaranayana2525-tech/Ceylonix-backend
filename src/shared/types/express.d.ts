import { AdminRole } from '@prisma/client';

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedAdmin;
      requestId?: string;
    }
  }
}

export {};
