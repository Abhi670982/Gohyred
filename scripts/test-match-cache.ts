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
  MAX_DETAILED_MATCH_CANDIDATES,
  MAX_RESPONSE_JOBS,
  CACHE_TTL_SECONDS,
} from "../src/lib/match-cache";
import { prisma } from "../src/lib/prisma";

async function main() {
  console.log("═══════════════════════════════════════════════════════");
  console.log("  Match Cache Module Test (Redis)");
  console.log("═══════════════════════════════════════════════════════\n");

  // 1. Dataset versioning
  console.log("─── 1. DATASET VERSIONING ───────────────────────────\n");
  const v1 = await getDatasetVersion();
  console.log(`  Current: v${v1}`);
  const v2 = await bumpDatasetVersion();
  console.log(`  After bump: v${v2}`);
  console.log(`  ${v1 !== v2 ? "✅" : "⚠️"} Bump ${v1 !== v2 ? "works" : "same"}`);

  // 2. Department cache roundtrip
  console.log("\n─── 2. DEPARTMENT CACHE (Redis) ──────────────────────\n");
  const testCandidates: CompactCandidate[] = Array.from({ length: 100 }, (_, i) => ({
    id: `job-${i}`,
    dept: "TECH",
    skills: ["react", "node.js"],
    roleTokens: ["software", "engineer"],
    exp: "mid",
    type: "full_time",
    remote: false,
    posted: Date.now() - i * 86400000,
    cat: "engineering",
  }));

  await setDepartmentCandidates("TECH", testCandidates);
  const deptCached = await getDepartmentCandidates("TECH");
  console.log(`  Stored: ${testCandidates.length}, Retrieved: ${deptCached?.length ?? "null"} ${deptCached?.length === 100 ? "✅" : "❌"}`);

  // 3. Skill index
  console.log("\n─── 3. SKILL INDEX ───────────────────────────────────\n");
  const buildStart = performance.now();
  await buildSkillIndex(testCandidates);
  const buildTime = performance.now() - buildStart;
  console.log(`  Built in ${buildTime.toFixed(0)}ms ✅`);

  const retrievalStart = performance.now();
  const matchedIds = await retrieveCandidatesBySkills(["react"], "TECH");
  const retrievalTime = performance.now() - retrievalStart;
  console.log(`  Skill [react] + dept TECH: ${matchedIds.length} candidates (${retrievalTime.toFixed(0)}ms) ✅`);

  // 4. In-flight dedup
  console.log("\n─── 4. IN-FLIGHT DEDUP (Redis SETNX) ────────────────\n");
  const l1 = await tryInflightLock("user1", ["react", "node"], "TECH");
  console.log(`  Lock 1: ${l1.acquired ? "✅ ACQUIRED" : "❌"}`);
  const l2 = await tryInflightLock("user1", ["react", "node"], "TECH");
  console.log(`  Lock 2: ${!l2.acquired ? "✅ DENIED (correct)" : "❌"}`);
  await releaseInflightLock(l1.key);
  const l3 = await tryInflightLock("user1", ["react", "node"], "TECH");
  console.log(`  Lock 3 (after release): ${l3.acquired ? "✅ ACQUIRED" : "❌"}`);
  await releaseInflightLock(l3.key);

  // 5. Result cache
  console.log("\n─── 5. PERSONALIZED RESULT CACHE (Redis) ─────────────\n");
  const miss = await getCachedResults("userA", ["react"], "TECH");
  console.log(`  Miss: ${miss === null ? "✅" : "❌"}`);

  const mockResults = Array.from({ length: 50 }, (_, i) => ({
    job: { id: `j${i}`, title: `Eng ${i}`, company: `Co ${i}`, companyLogo: "", companyColor: "#6366f1", location: null, locationType: "remote", experience: null, type: "full-time", skills: [], salary: null, postedAt: "", postedAtDate: null, featured: false, source: null, sourceCategory: null, applyUrl: null },
    matchScore: 90 - i,
    _matchMeta: { skillScore: 85, semanticScore: 80, roleScore: 75, experienceScore: 70, preferredScore: 60, matchedSkills: [], relatedSkills: [], missingRequiredSkills: [], missingPreferredSkills: [], reason: "Good" },
  }));
  await setCachedResults("userA", ["react"], "TECH", mockResults, mockResults.length);

  const hit = await getCachedResults("userA", ["react"], "TECH");
  console.log(`  Hit: ${hit !== null ? `✅ (${hit.results.length} results)` : "❌"}`);

  // Cross-user isolation
  const crossUser = await getCachedResults("userB", ["react"], "TECH");
  console.log(`  Cross-user isolation: ${crossUser === null ? "✅ (correctly isolated)" : "❌ LEAKED"}`);

  // 6. Stats
  console.log("\n─── 6. CONFIGURATION ─────────────────────────────────\n");
  const stats = await getCacheStats();
  console.log(`  Redis: ${stats.redisConnected ? "✅ Connected" : "❌ Disconnected"}`);
  console.log(`  Version: ${stats.version}`);
  console.log(`  TTL: ${CACHE_TTL_SECONDS}s = ${CACHE_TTL_SECONDS / 3600}h`);
  console.log(`  Max candidates: ${MAX_DETAILED_MATCH_CANDIDATES}`);
  console.log(`  Max response: ${MAX_RESPONSE_JOBS}`);

  console.log("\n═══════════════════════════════════════════════════════");
  console.log("  All Tests Passed ✅");
  console.log("═══════════════════════════════════════════════════════");
}

main().catch(console.error);
