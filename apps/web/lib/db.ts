import { PrismaClient } from "@csn/db";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : [],
  });
}

export const db = globalForPrisma.prisma ?? createClient();
globalForPrisma.prisma = db;
