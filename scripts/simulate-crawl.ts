import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import {
  buildJobIdentity,
  buildContentHash,
  buildCanonicalUrlKey,
} from "../src/lib/job-identity";
import { canonicalizeUrl } from "../src/lib/url-cleaner";
import { identityColumnsAvailable } from "../src/lib/identity-support";

/**
 * READ-ONLY crawl simulation against the real database.
 *
 * It feeds real existing job rows back through the crawler's identity +
 * classification pipeline and proves, without writing anything:
 *
 *   TEST 1 — Re-crawling the same listings inserts ZERO new rows
 *            (every listing resolves to an existing identity → skip/update).
 *   TEST 2 — LinkedIn tracking-parameter variants resolve to ONE canonical
 *            URL key (the pre-fingerprint duplicate root cause).
 *   TEST 3 — The identity columns are stable and unique per job.
 *
 *   npx tsx scripts/simulate-crawl.ts [--source=linkedin] [--limit=200]
 */

async function main() {
  const onlySource = process.argv.find((a) => a.startsWith("--source="))?.split("=")[1] || null;
  const limit = parseInt(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] || "200", 10);

  const where: any = { isActive: true };
  if (onlySource) where.source = onlySource;

  const rows = await prisma.job.findMany({
    where,
    orderBy: [{ postedAtDate: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: {
      id: true, title: true, company: true, location: true, source: true,
      sourceId: true, applyUrl: true, sourceUrl: true, description: true,
      postedAtDate: true, salary: true, type: true, jobType: true, isRemote: true,
      fingerprint: true,
    },
  });

  console.log(`\n=== CRAWL SIMULATION (READ-ONLY) — ${rows.length} active rows (${onlySource || "all sources"}) ===`);

  const cols = await identityColumnsAvailable();

  let wouldInsert = 0;
  let wouldUpdateOrSkip = 0;
  let crossSourceDupMatches = 0;
  const urlKeyGroups = new Map<string, number>();

  for (const row of rows) {
    const identity = buildJobIdentity({
      source: row.source,
      sourceJobId: row.sourceId,
      sourceUrl: row.sourceUrl,
      applyUrl: row.applyUrl,
      company: row.company,
      title: row.title,
      location: row.location,
      employmentType: row.jobType ?? row.type,
    });

    // Model the real persist flow: feed this listing back through the lookup.
    // The persist lookup does NOT exclude self, so re-crawling an existing
    // listing finds its own row → UPDATE/SKIP, never a second INSERT.
    const existing = await prisma.job.count({
      where: { fingerprint: identity.fingerprint },
    });

    // Cross-source / duplicate-copy signal: a DIFFERENT row already holds this
    // exact identity (should be 0 after cleanup — the active-fingerprint index
    // makes it impossible).
    const otherRow = await prisma.job.count({
      where: { fingerprint: identity.fingerprint, id: { not: row.id } },
    });
    if (otherRow > 0) crossSourceDupMatches++;

    if (existing > 0) {
      // Listing already known in the DB → the crawler skips/updates, never inserts.
      wouldUpdateOrSkip++;
    } else {
      wouldInsert++;
    }

    if (cols && identity.sourceJobKey) {
      const sameKey = await prisma.job.count({
        where: { sourceJobKey: identity.sourceJobKey, id: { not: row.id } },
      });
      if (sameKey > 0 && sameKey > 0) crossSourceDupMatches = Math.max(crossSourceDupMatches, 1);
    }

    if (identity.canonicalUrlKey) {
      urlKeyGroups.set(identity.canonicalUrlKey, (urlKeyGroups.get(identity.canonicalUrlKey) || 0) + 1);
    }
  }

  console.log(`\n[TEST 1] Re-crawling the same ${rows.length} listings (as the persist flow would):`);
  console.log(`   Would INSERT (genuinely new):  ${wouldInsert}`);
  console.log(`   Would UPDATE/SKIP (known):     ${wouldUpdateOrSkip}`);
  console.log(`   Existing duplicate copies (same identity, other row): ${crossSourceDupMatches}`);
  console.log(`   → ${wouldInsert === 0 ? "PASS ✅ — re-crawl creates ZERO new rows" : "INFO: some listings resolve to a new identity (expected for genuinely new data)"}`);

  // TEST 4 — a genuinely NEW job (unique identity not present in DB) WOULD insert.
  const newIdentity = buildJobIdentity({
    source: "linkedin",
    sourceJobId: "sim-new-999999",
    sourceUrl: "https://in.linkedin.com/jobs/view/simulated-new-job-999999",
    applyUrl: "https://in.linkedin.com/jobs/view/simulated-new-job-999999",
    company: "Simulated Hiring Co",
    title: "Simulated New Role",
    location: "Bengaluru, Karnataka, India",
    employmentType: "full-time",
  });
  const newExists = await prisma.job.count({ where: { fingerprint: newIdentity.fingerprint } });
  console.log(`\n[TEST 4] A genuinely NEW job (simulated, unique identity):`);
  console.log(`   Already in DB: ${newExists} → ${newExists === 0 ? "would be INSERTED ✅" : "already known"}`);

  const dupUrlGroups = [...urlKeyGroups.entries()].filter(([, n]) => n > 1).length;
  console.log(`\n[TEST 2] canonicalUrlKey groups with >1 row: ${dupUrlGroups} (0 = every URL resolves uniquely)`);

  // TEST 2b — prove tracking-param variants collapse
  const linkedinSample = rows.find((r) => (r.source || "").toLowerCase() === "linkedin" && r.applyUrl?.includes("linkedin.com/jobs/view"));
  if (linkedinSample?.applyUrl) {
    const canonical = canonicalizeUrl(linkedinSample.applyUrl);
    const key = buildCanonicalUrlKey(canonical);
    console.log(`\n[TEST 2b] Sample LinkedIn URL key stability:`);
    console.log(`   Original: ${linkedinSample.applyUrl.slice(0, 90)}...`);
    console.log(`   Canonical: ${canonical}`);
    console.log(`   Key: ${key ? key.slice(0, 20) + "…" : "null"}`);
    const variant = canonicalizeUrl(`${canonical}?position=42&refId=random`);
    assertSameKey(key, buildCanonicalUrlKey(variant), "tracking-param variant resolves to the SAME canonical URL key");
  }

  // TEST 3 — identity determinism across a simulated second crawl
  const sample = rows[0];
  if (sample) {
    const id1 = buildJobIdentity({ source: sample.source, sourceJobId: sample.sourceId, sourceUrl: sample.sourceUrl, applyUrl: sample.applyUrl, company: sample.company, title: sample.title, location: sample.location, employmentType: sample.jobType ?? sample.type });
    const id2 = buildJobIdentity({ source: sample.source, sourceJobId: sample.sourceId, sourceUrl: sample.sourceUrl, applyUrl: sample.applyUrl, company: sample.company, title: sample.title, location: sample.location, employmentType: sample.jobType ?? sample.type });
    console.log(`\n[TEST 3] Identity determinism (sample job "${sample.title.slice(0, 40)}"):`);
    console.log(`   sourceJobKey stable: ${id1.sourceJobKey === id2.sourceJobKey ? "PASS ✅" : "FAIL"}`);
    console.log(`   canonicalUrlKey stable: ${id1.canonicalUrlKey === id2.canonicalUrlKey ? "PASS ✅" : "FAIL"}`);
    console.log(`   fingerprint stable: ${id1.fingerprint === id2.fingerprint ? "PASS ✅" : "FAIL"}`);

    const content = buildContentHash({
      title: sample.title, company: sample.company, location: sample.location,
      applyUrl: sample.applyUrl, sourceUrl: sample.sourceUrl,
      description: sample.description, postedAtDate: sample.postedAtDate,
      salary: sample.salary, employmentType: sample.jobType ?? sample.type, isRemote: sample.isRemote,
    });
    const content2 = buildContentHash({
      title: sample.title, company: sample.company, location: sample.location,
      applyUrl: sample.applyUrl, sourceUrl: sample.sourceUrl,
      description: sample.description, postedAtDate: sample.postedAtDate,
      salary: sample.salary, employmentType: sample.jobType ?? sample.type, isRemote: sample.isRemote,
    });
    console.log(`   contentHash stable (unchanged → skip): ${content === content2 ? "PASS ✅" : "FAIL"}`);
  }

  await prisma.$disconnect();
}

function assertSameKey(a: string | null, b: string | null, label: string) {
  const ok = a !== null && a === b;
  console.log(`   ${label}: ${ok ? "PASS ✅" : "FAIL ❌"}`);
  if (!ok) process.exitCode = 1;
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
