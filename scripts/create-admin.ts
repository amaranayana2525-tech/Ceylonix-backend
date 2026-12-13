import 'dotenv/config';
import { AdminRole, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { hashPassword } from '../src/shared/utils/crypto';

const prisma = new PrismaClient();

function parseArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index !== -1 && process.argv[index + 1]) {
    return process.argv[index + 1];
  }
  return undefined;
}

const inputSchema = z.object({
  email: z.string().trim().email(),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .regex(/[A-Z]/, 'Password must contain an uppercase letter')
    .regex(/[0-9]/, 'Password must contain a digit'),
  fullName: z.string().trim().min(2).max(120),
  role: z.nativeEnum(AdminRole).default('SUPER_ADMIN'),
});

async function main() {
  const emailRaw = parseArg('--email') || process.env.INITIAL_ADMIN_EMAIL;
  const passwordRaw = parseArg('--password') || process.env.INITIAL_ADMIN_PASSWORD;
  const fullNameRaw =
    parseArg('--name') || process.env.INITIAL_ADMIN_NAME || 'Ceylonix Super Admin';
  const roleRaw = (parseArg('--role') as AdminRole | undefined) || 'SUPER_ADMIN';

  const parsed = inputSchema.safeParse({
    email: emailRaw,
    password: passwordRaw,
    fullName: fullNameRaw,
    role: roleRaw,
  });

  if (!parsed.success) {
    console.error(
      'Usage: pnpm run admin:create -- --email admin@example.com --password StrongPassword1 --name "Admin Name" --role SUPER_ADMIN'
    );
    console.error('Validation errors:', parsed.error.flatten().fieldErrors);
    process.exit(1);
  }

  const email = parsed.data.email.toLowerCase();
  const passwordHash = await hashPassword(parsed.data.password);

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      fullName: parsed.data.fullName,
      passwordHash,
      role: parsed.data.role,
      status: 'ACTIVE',
      deletedAt: null,
    },
    create: {
      email,
      fullName: parsed.data.fullName,
      passwordHash,
      role: parsed.data.role,
      status: 'ACTIVE',
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      status: true,
    },
  });

  console.log('Admin account provisioned successfully:', user);
}

main()
  .catch((err) => {
    console.error('Failed to provision admin user:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
