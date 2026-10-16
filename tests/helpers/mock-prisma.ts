/**
 * Isolated offline mock for PrismaClient in unit and integration test suites.
 *
 * Guarantees:
 * 1. Satisfies src/lib/prisma.ts requirements ($connect, proWaitlist, startup).
 * 2. Uses a Proxy delegate handler so any model access (e.g. careerBoard, crawlerCheckpoint,
 *    fetchLog, startupDiscoveryBatch) returns a safe default mock instead of undefined.
 * 3. Prevents src/lib/prisma.ts's stale-cache purge (which calls `delete globalForPrisma.prisma`
 *    and attempts real DB connections whenever an unmocked property is accessed).
 * 4. Allows individual test cases to override any model method (e.g. prisma.job.findMany).
 * 5. Guarantees 0 bytes egress, 0 database network calls, and 0 production/local DB dependencies.
 */

export function setupMockPrisma() {
  process.env.DATABASE_URL = "postgresql://mock:mock@localhost:5432/mock";

  function createModelMock() {
    return {
      findMany: async () => [],
      findUnique: async () => null,
      findFirst: async () => null,
      create: async (args: any) => ({ id: "mock-id", ...(args?.data || {}) }),
      createMany: async () => ({ count: 0 }),
      update: async (args: any) => ({ id: args?.where?.id || "mock-id", ...(args?.data || {}) }),
      updateMany: async () => ({ count: 0 }),
      upsert: async (args: any) => ({
        id: args?.where?.id || "mock-id",
        ...(args?.create || {}),
        ...(args?.update || {}),
      }),
      delete: async () => ({ id: "mock-id" }),
      deleteMany: async () => ({ count: 0 }),
      count: async () => 0,
    };
  }

  const modelDelegates = new Map<string, any>();
  function getDelegate(name: string) {
    if (!modelDelegates.has(name)) {
      modelDelegates.set(name, createModelMock());
    }
    return modelDelegates.get(name);
  }

  const baseMock: any = {
    ["$connect"]: async () => {},
    ["$disconnect"]: async () => {},
    ["$transaction"]: async (fnOrArray: any) => {
      if (typeof fnOrArray === "function") {
        return fnOrArray(mockPrisma);
      }
      return Promise.all(fnOrArray);
    },
    _isFallbackProxy: false,
    proWaitlist: getDelegate("proWaitlist"),
    startup: getDelegate("startup"),
  };

  const mockPrisma: any = new Proxy(baseMock, {
    get(target, prop: string | symbol) {
      if (typeof prop === "symbol") return undefined;
      if (prop in target) return target[prop];
      return getDelegate(prop);
    },
    set(target, prop: string | symbol, value: any) {
      if (typeof prop === "string") {
        target[prop] = value;
        modelDelegates.set(prop, value);
      }
      return true;
    },
  });

  (globalThis as any).prisma = mockPrisma;
  return mockPrisma;
}
