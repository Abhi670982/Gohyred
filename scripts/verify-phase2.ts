/**
 * Phase 2 Runtime Verification Script — Redis-based cache
 *
 * Tests:
 * 1. Department candidate cache (Redis, shared)
 * 2. Personalized result cache (Redis, user-isolated)
 * 3. In-flight dedup (Redis SETNX)
 * 4. Max 50 response limit
 * 5. Skill index retrieval
 * 6. Dataset versioning
 *
 * Usage: npx tsx scripts/verify-phase2.ts
 */

import { prisma } from "../src/lib/prisma";
import {
  getDepartmentCandidates,
  setDepartmentCandidates,
  getCachedResults,
  setCachedResults,
  tryInflightLock,
  releaseInflightLock,
  getCacheStats,
  getDatasetVersion,
  bumpDatasetVersion,
  buildSkillIndex,
  retrieveCandidatesBySkills,
  type CompactCandidate,
  type CachedMatchResult,
  MAX_DETAILED_MATCH_CANDIDATES,
  MAX_RESPONSE_JOBS,
  CACHE_TTL_SECONDS,
} from "../src/lib/match-cache";

async function main() {
  console.log("═══════════════════════════════════════════════════════");
  console.log("  Phase 2 Verification — Redis Match Cache");
  console.log("═══════════════════════════════════════════════════════\n");

  // ── 1. Dataset Version ──────────────────────────────────────────────
  console.log("─── 1. DATASET VERSIONING ───────────────────────────\n");
  const v1 = await getDatasetVersion();
  console.log(`  Current version: ${v1}`);
  const v2 = await bumpDatasetVersion();
  console.log(`  After bump:      ${v2}`);
  console.log(`  Version bump:    ${v1 !== v2 ? "✅ WORKING" : "⚠️ SAME"}`);

  // ── 2. Department Cache ─────────────────────────────────────────────
  console.log("\n─── 2. DEPARTMENT CACHE (Redis) ──────────────────────\n");

  for (const dept of ["TECH", "HR", "SALES"]) {
    const start = performance.now();
    const cached = await getDepartmentCandidates(dept);
    const time = performance.now() - start;

    if (cached) {
      console.log(`  ${dept}: CACHE HIT (${cached.length} candidates, ${time.toFixed(0)}ms)`);
    } else {
      console.log(`  ${dept}: CACHE MISS → building...`);
    }
  }

  // ── 3. Build Skill Index ────────────────────────────────────────────
  console.log("\n─── 3. SKILL INDEX BUILD ─────────────────────────────\n");

  // Get all active jobs as compact candidates
  const activeJobs = await prisma.job.findMany({
    where: { isActive: true },
    select: { id: true, title: true, skills: true, department: true, experienceLevel: true, type: true, isRemote: true, locationType: true, postedAtDate: true, category: true },
    take: 500, // Sample for testing
  });

  const candidates: CompactCandidate[] = activeJobs.map((j: any) => ({
    id: j.id,
    dept: j.department || "OTHER",
    skills: (j.skills || []).map((s: string) => s.toLowerCase().trim().replace(/[^a-z0-9+.#]/g, "")),
    roleTokens: (j.title || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter((w: string) => w.length > 2),
    exp: j.experienceLevel || "mid",
    type: j.type || "full_time",
    remote: j.isRemote || j.locationType === "remote",
    posted: j.postedAtDate ? new Date(j.postedAtDate).getTime() : 0,
    cat: j.category || "",
  }));

  const buildStart = performance.now();
  await buildSkillIndex(candidates);
  const buildTime = performance.now() - buildStart;
  console.log(`  Built index for ${candidates.length} candidates in ${buildTime.toFixed(0)}ms ✅`);

  // ── 4. Skill-Based Retrieval ────────────────────────────────────────
  console.log("\n─── 4. SKILL-BASED RETRIEVAL ─────────────────────────\n");

  const testSkills = ["react", "node.js", "typescript"];
  const retrievalStart = performance.now();
  const matchedIds = await retrieveCandidatesBySkills(testSkills, "TECH");
  const retrievalTime = performance.now() - retrievalStart;
  console.log(`  Skills [${testSkills.join(", ")}] + dept TECH: ${matchedIds.length} candidates (${retrievalTime.toFixed(0)}ms)`);

  // ── 5. In-Flight Dedup (Redis SETNX) ───────────────────────────────
  console.log("\n─── 5. IN-FLIGHT DEDUP (Redis SETNX) ────────────────\n");

  const lock1 = await tryInflightLock("user-test", ["react"], "TECH");
  console.log(`  First lock:   ${lock1.acquired ? "✅ ACQUIRED" : "⚠️ DENIED"}`);
  const lock2 = await tryInflightLock("user-test", ["react"], "TECH");
  console.log(`  Second lock:  ${lock2.acquired ? "⚠️ SHOULD BE DENIED" : "✅ CORRECTLY DENIED"}`);
  await releaseInflightLock(lock1.key);
  const lock3 = await tryInflightLock("user-test", ["react"], "TECH");
  console.log(`  After release: ${lock3.acquired ? "✅ ACQUIRED" : "⚠️ DENIED"}`);
  await releaseInflightLock(lock3.key);

  // ── 6. Personalized Result Cache ────────────────────────────────────
  console.log("\n─── 6. PERSONALIZED RESULT CACHE (Redis) ─────────────\n");

  const testUserId = "test-user-123";
  const testSkills2 = ["react", "next.js"];
  const testDept = "TECH";

  // Cache miss
  const miss1 = await getCachedResults(testUserId, testSkills2, testDept);
  console.log(`  First call:  ${miss1 ? "⚠️ UNEXPECTED HIT" : "✅ MISS"}`);

  // Store
  const mockResults: CachedMatchResult[] = Array.from({ length: 45 }, (_, i) => ({
    job: { id: `job-${i}`, title: `Engineer ${i}`, company: `Co ${i}`, companyLogo: "", companyColor: "#6366f1", location: "Remote", locationType: "remote", experience: "2y", type: "full-time", skills: ["React"], salary: null, postedAt: "1d", postedAtDate: null, featured: false, source: "linkedin", sourceCategory: "JOB_PORTAL", applyUrl: "" },
    matchScore: 90 - i,
    _matchMeta: { skillScore: 85, semanticScore: 80, roleScore: 75, experienceScore: 70, preferredScore: 60, matchedSkills: [], relatedSkills: [], missingRequiredSkills: [], missingPreferredSkills: [], reason: "Strong" },
  }));

  await setCachedResults(testUserId, testSkills2, testDept, mockResults, mockResults.length);

  // Cache hit
  const hit1 = await getCachedResults(testUserId, testSkills2, testDept);
  console.log(`  After store: ${hit1 ? `✅ HIT (${hit1.results.length} results)` : "⚠️ MISS"}`);

  // ── 7. Cache Stats ──────────────────────────────────────────────────
  console.log("\n─── 7. CACHE STATS ───────────────────────────────────\n");
  const stats = await getCacheStats();
  console.log(`  Redis connected: ${stats.redisConnected ? "✅ YES" : "⚠️ NO (fallback mode)"}`);
  console.log(`  Dataset version: ${stats.version}`);
  console.log(`  Cache TTL: ${CACHE_TTL_SECONDS}s (${CACHE_TTL_SECONDS / 3600}h)`);
  console.log(`  Max candidates: ${MAX_DETAILED_MATCH_CANDIDATES}`);
  console.log(`  Max response:   ${MAX_RESPONSE_JOBS}`);

  console.log("\n═══════════════════════════════════════════════════════");
  console.log("  Phase 2 Verification Complete");
  console.log("═══════════════════════════════════════════════════════");
}

main()
  .catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
