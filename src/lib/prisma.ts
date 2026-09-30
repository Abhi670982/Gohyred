import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as {
  prisma: (PrismaClient & { _isFallbackProxy?: boolean }) | undefined;
};

function createFallbackProxy(): PrismaClient {
  const createProxy = (path: string): any => {
    const fn = function () {
      throw new Error(`Cannot call ${path}: DATABASE_URL environment variable is missing`);
    };
    return new Proxy(fn, {
      get: (_target, prop: string) => {
        if (prop === "_isFallbackProxy") return true;
        if (typeof prop === "symbol") return undefined;
        return createProxy(`${path}.${prop}`);
      },
    });
  };
  return createProxy("prisma");
}

function getPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.warn("[Prisma Client] DATABASE_URL environment variable is not defined");
    return createFallbackProxy();
  }

  // Check if cached client is valid and contains proWaitlist and startup models
  if (
    globalForPrisma.prisma &&
    typeof globalForPrisma.prisma.$connect === "function" &&
    !globalForPrisma.prisma._isFallbackProxy &&
    Boolean((globalForPrisma.prisma as any).proWaitlist) &&
    Boolean((globalForPrisma.prisma as any).startup)
  ) {
    return globalForPrisma.prisma;
  }

  // If cached client is invalid or stale, purge it
  if (globalForPrisma.prisma) {
    delete globalForPrisma.prisma;
  }

  try {
    const isSupabase = connectionString.includes("supabase.com") || connectionString.includes("pooler");
    const pool = new Pool({
      connectionString,
      max: 10,
      ssl: isSupabase ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
    });
    const adapter = new PrismaPg(pool);
    const client = new PrismaClient({ adapter });

    globalForPrisma.prisma = client;
    return client;
  } catch (err) {
    console.error("[Prisma Client] Failed to initialize PrismaClient:", err);
    return createFallbackProxy();
  }
}

// Proxy wrapper ensures dynamic resolution on every property access,
// completely eliminating stale client references during Next.js hot reloads.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop: string | symbol) {
    let client = getPrismaClient();
    let value = (client as any)[prop];

    // If a property (e.g. model delegate like startup) is undefined on the cached client,
    // the cached client in globalThis is stale. Invalidate it and re-instantiate.
    if (
      value === undefined &&
      typeof prop === "string" &&
      !prop.startsWith("$") &&
      !prop.startsWith("_")
    ) {
      if (globalForPrisma.prisma) {
        delete globalForPrisma.prisma;
      }
      client = getPrismaClient();
      value = (client as any)[prop];
    }

    if (typeof value === "function") {
      return value.bind(client);
    }
    return value;
  },
});
