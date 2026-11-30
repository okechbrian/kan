import type { PrismaClient } from "@prisma/client";

const globalDatabase = globalThis as typeof globalThis & { kanPrisma?: PrismaClient };

export function boundedPostgresUrl(value: string) {
  const connection = new URL(value);
  for (const [key,limit] of Object.entries({connection_limit:"3",connect_timeout:"10",pool_timeout:"10",socket_timeout:"15"})) {
    if(!connection.searchParams.has(key)) connection.searchParams.set(key,limit);
  }
  return connection.toString();
}

/** Reuse one pool per server process; never open/disconnect a pool per sync request. */
export function getServerDb(): PrismaClient | null {
  if (!process.env.DATABASE_URL) return null;
  if (!globalDatabase.kanPrisma) {
    const { PrismaClient } = require("@prisma/client") as typeof import("@prisma/client");
    globalDatabase.kanPrisma = new PrismaClient({ datasources: { db: { url: boundedPostgresUrl(process.env.DATABASE_URL) } } });
  }
  return globalDatabase.kanPrisma;
}
