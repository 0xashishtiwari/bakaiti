import { PrismaClient } from '@prisma/client';
import { config } from '../config/env';

// Prisma reads DATABASE_URL from the process environment (loaded via
// dotenv in server.ts). In dev/test we fall back to the validated
// default so importing this module never throws before a query runs.
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = config.databaseUrl;
}

export const prisma = new PrismaClient({
  log: config.isProduction ? ['warn', 'error'] : ['warn', 'error'],
});

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
