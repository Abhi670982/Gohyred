import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { getActiveJobWhereClause } from "@/lib/job-freshness";

const pool = new Pool({ connectionString: "postgresql://invalid:invalid@127.0.0.1:1/none", connectionTimeoutMillis: 1000 });
const client = new PrismaClient({ adapter: new PrismaPg(pool) } as any);

const now = new Date();
const maxAgeCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
const futureCutoff = new Date(now.getTime() + 60 * 60 * 1000);

const subconditions: Record<string, any> = {
  "branch-expiry": { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
  "branch-future": { OR: [{ postedAtDate: null }, { postedAtDate: { lte: futureCutoff } }] },
  "branch-freshness": {
    OR: [
      { expiresAt: { not: null } },
      { postedAtDate: { gte: maxAgeCutoff } },
      { postedAtDate: null, fetchedAt: { gte: maxAgeCutoff } },
      { postedAtDate: null, fetchedAt: null },
    ],
  },
  "leaf-exp-not-null": { OR: [{ expiresAt: { not: null } }] },
  "leaf-posted-gte": { OR: [{ postedAtDate: { gte: maxAgeCutoff } }] },
  "leaf-dateless-fetched": { OR: [{ postedAtDate: null, fetchedAt: { gte: maxAgeCutoff } }] },
  "leaf-dateless-both-null": { OR: [{ postedAtDate: null, fetchedAt: null }] },
  "leaf-dateless-both-null-bare": { postedAtDate: null, fetchedAt: null },
  "leaf-fetched-gte-bare": { fetchedAt: { gte: maxAgeCutoff } },
};

const where = getActiveJobWhereClause();

async function main() {
  for (const [name, cond] of Object.entries(subconditions)) {
    try {
      await client.job.findMany({ where: cond, take: 1 });
      console.log(`[OK]   ${name}`);
    } catch (err: any) {
      const lines = String(err?.message || err).split("\n").filter((l) => l.trim());
      console.log(`[FAIL] ${name} — ${lines[lines.length - 1]} ${lines[0]}`);
    }
  }
  // Confirm the full clause also fails standalone
  try {
    await client.job.findMany({ where, take: 1 });
    console.log("[OK]   full clause");
  } catch (err: any) {
    const lines = String(err?.message || err).split("\n").filter((l) => l.trim());
    console.log(`[FAIL] full clause — ${lines[lines.length - 1]}`);
  }
  // And which model fields does the generated client know?
  const model = (client as any)._baseDmmf?.modelMap?.Job;
  void model;
  await client.$disconnect();
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
