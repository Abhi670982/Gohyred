import assert from "assert";
import { parseQueryIntent } from "@/lib/taxonomy";
import { buildJobsCacheKey, buildJobsCountCacheKey } from "@/lib/jobs-cache";
import { Prisma } from "@prisma/client";

console.log("============================================================");
console.log("Phase 2K — Search Query Intent Integration Test Suite");
console.log("============================================================");

let totalIntegrationTests = 0;

function trackTest(name: string, fn: () => void) {
  totalIntegrationTests++;
  try {
    fn();
  } catch (err) {
    console.error(`❌ Integration Test Failure in: ${name}`);
    throw err;
  }
}

// ─── Query Builder Emulators Matching Implementation Exactly ────────────────
function buildTestJobsConditions(q: string) {
  const parsedIntent = q ? parseQueryIntent(q) : undefined;
  const andConditions: Prisma.JobWhereInput[] = [];

  if (q) {
    const textOrConditions: Prisma.JobWhereInput[] = [
      { title: { contains: q, mode: "insensitive" } },
      { company: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];

    if (parsedIntent?.occupation) {
      textOrConditions.push({
        title: { contains: parsedIntent.occupation.canonicalTitle, mode: "insensitive" },
      });
      if (parsedIntent.occupation.name !== parsedIntent.occupation.canonicalTitle) {
        textOrConditions.push({
          title: { contains: parsedIntent.occupation.name, mode: "insensitive" },
        });
      }
    } else if (parsedIntent?.profession && !parsedIntent.occupation) {
      if (parsedIntent.profession.departmentCode) {
        textOrConditions.push({
          department: parsedIntent.profession.departmentCode,
        });
      }
    }

    andConditions.push({ OR: textOrConditions });
  }

  return { conditions: { AND: andConditions }, parsedIntent };
}

function runSearchIntegrationTests() {
  // ─── SUITE 1: 20 BENCHMARK SEARCH INTENT QUERIES ───────────────────────────
  console.log("\n[Suite 1] Testing 20 Benchmark Query Intent Search Constructions...");

  // 1. backend engineer
  trackTest("1. backend engineer", () => {
    const res = buildTestJobsConditions("backend engineer");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "backend-engineer");
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.ok(orClauses.some((c: any) => c.title?.contains === "backend engineer"));
    assert.ok(orClauses.some((c: any) => c.title?.contains === "Backend Engineer"));
  });

  // 2. frontend developer react
  trackTest("2. frontend developer react", () => {
    const res = buildTestJobsConditions("frontend developer react");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "frontend-engineer");
    assert.ok(res.parsedIntent?.skills.includes("react"));
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.ok(orClauses.some((c: any) => c.title?.contains === "frontend developer react"));
    assert.ok(orClauses.some((c: any) => c.title?.contains === "Frontend Engineer"));
  });

  // 3. full stack developer
  trackTest("3. full stack developer", () => {
    const res = buildTestJobsConditions("full stack developer");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "fullstack-engineer");
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.ok(orClauses.some((c: any) => c.title?.contains === "Full Stack Engineer"));
  });

  // 4. data scientist
  trackTest("4. data scientist", () => {
    const res = buildTestJobsConditions("data scientist");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "data-scientist");
    assert.strictEqual(res.parsedIntent?.profession?.id, "data-ai");
  });

  // 5. machine learning engineer
  trackTest("5. machine learning engineer", () => {
    const res = buildTestJobsConditions("machine learning engineer");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "machine-learning-engineer");
    assert.strictEqual(res.parsedIntent?.profession?.id, "data-ai");
  });

  // 6. devops engineer
  trackTest("6. devops engineer", () => {
    const res = buildTestJobsConditions("devops engineer");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "devops-engineer");
    assert.strictEqual(res.parsedIntent?.profession?.id, "infrastructure-cloud-devops");
    assert.notStrictEqual(res.parsedIntent?.occupation?.id, "software-engineer");
  });

  // 7. sales engineer (must NOT become Software Engineer)
  trackTest("7. sales engineer -> Sales / Solutions Engineer", () => {
    const res = buildTestJobsConditions("sales engineer");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "sales-solutions-engineer");
    assert.strictEqual(res.parsedIntent?.profession?.id, "sales-solutions");
    assert.notStrictEqual(res.parsedIntent?.occupation?.id, "software-engineer");
  });

  // 8. account executive (must NOT become Engineer)
  trackTest("8. account executive -> Account Executive", () => {
    const res = buildTestJobsConditions("account executive");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "account-executive");
    assert.strictEqual(res.parsedIntent?.profession?.id, "sales-solutions");
    assert.notStrictEqual(res.parsedIntent?.profession?.id, "software-engineering");
  });

  // 9. business analyst (must NOT become Data Analyst)
  trackTest("9. business analyst -> Business Analyst", () => {
    const res = buildTestJobsConditions("business analyst");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "business-analyst");
    assert.strictEqual(res.parsedIntent?.profession?.id, "operations-marketing-support");
    assert.notStrictEqual(res.parsedIntent?.occupation?.id, "data-analyst");
  });

  // 10. financial analyst (must NOT become Data Analyst)
  trackTest("10. financial analyst -> Financial Analyst", () => {
    const res = buildTestJobsConditions("financial analyst");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "financial-analyst");
    assert.strictEqual(res.parsedIntent?.profession?.id, "finance-accounting");
    assert.notStrictEqual(res.parsedIntent?.occupation?.id, "data-analyst");
  });

  // 11. product manager
  trackTest("11. product manager -> Product Manager", () => {
    const res = buildTestJobsConditions("product manager");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "product-manager");
    assert.strictEqual(res.parsedIntent?.profession?.id, "product-project-management");
  });

  // 12. graphic designer
  trackTest("12. graphic designer -> Graphic Designer", () => {
    const res = buildTestJobsConditions("graphic designer");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "graphic-designer");
    assert.strictEqual(res.parsedIntent?.profession?.id, "design-creative");
  });

  // 13. recruiter
  trackTest("13. recruiter -> Recruiter / Talent Partner", () => {
    const res = buildTestJobsConditions("recruiter");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "recruiter");
    assert.strictEqual(res.parsedIntent?.profession?.id, "human-resources");
  });

  // 14. accountant
  trackTest("14. accountant -> Accountant", () => {
    const res = buildTestJobsConditions("accountant");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "accountant");
    assert.strictEqual(res.parsedIntent?.profession?.id, "finance-accounting");
  });

  // 15. senior backend engineer python remote
  trackTest("15. senior backend engineer python remote", () => {
    const res = buildTestJobsConditions("senior backend engineer python remote");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "backend-engineer");
    assert.strictEqual(res.parsedIntent?.seniority, "Senior");
    assert.strictEqual(res.parsedIntent?.workMode, "remote");
    assert.ok(res.parsedIntent?.skills.includes("python"));
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.ok(orClauses.some((c: any) => c.title?.contains === "Backend Engineer"));
  });

  // 16. developer (ambiguous fallback)
  trackTest("16. developer -> Ambiguous Fallback", () => {
    const res = buildTestJobsConditions("developer");
    assert.strictEqual(res.parsedIntent?.occupation, null);
    assert.strictEqual(res.parsedIntent?.profession, null);
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.strictEqual(orClauses.length, 3); // exactly raw title, company, description
  });

  // 17. engineer (ambiguous fallback)
  trackTest("17. engineer -> Ambiguous Fallback", () => {
    const res = buildTestJobsConditions("engineer");
    assert.strictEqual(res.parsedIntent?.occupation, null);
    assert.strictEqual(res.parsedIntent?.profession, null);
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.strictEqual(orClauses.length, 3);
  });

  // 18. remote jobs (fallback + work mode)
  trackTest("18. remote jobs -> Work Mode + Free-Text Fallback", () => {
    const res = buildTestJobsConditions("remote jobs");
    assert.strictEqual(res.parsedIntent?.occupation, null);
    assert.strictEqual(res.parsedIntent?.workMode, "remote");
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.strictEqual(orClauses.length, 3);
  });

  // 19. executive assistant (negative pattern guard)
  trackTest("19. executive assistant -> Negative Pattern Guard", () => {
    const res = buildTestJobsConditions("executive assistant");
    assert.strictEqual(res.parsedIntent?.occupation, null);
    assert.strictEqual(res.parsedIntent?.profession, null);
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.strictEqual(orClauses.length, 3);
  });

  // 20. marketing manager
  trackTest("20. marketing manager -> Marketing Manager / Specialist", () => {
    const res = buildTestJobsConditions("marketing manager");
    assert.strictEqual(res.parsedIntent?.occupation?.id, "marketing-manager");
    assert.strictEqual(res.parsedIntent?.profession?.id, "operations-marketing-support");
    assert.notStrictEqual(res.parsedIntent?.occupation?.id, "engineering-manager");
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.ok(orClauses.some((c: any) => c.title?.contains === "Marketing Manager / Specialist"));
  });

  // ─── SUITE 2: CACHE DETERMINISM & VERSIONING ──────────────────────────────
  console.log("[Suite 2] Testing Cache Key Determinism & Strategy Versioning...");

  trackTest("buildJobsCacheKey includes taxonomy version 't1'", () => {
    const key = buildJobsCacheKey({
      version: "1",
      sourceVersion: "1",
      source: "all",
      category: "all",
      query: "backend engineer",
      location: "",
      skills: "",
      remote: "",
      jobType: "",
      experience: "",
      datePosted: "",
      department: "",
      sortBy: "latest",
      order: "desc",
      page: 1,
      limit: 20,
    });
    assert.ok(key.startsWith("jobs:t1:v1:sv1:"));
  });

  trackTest("buildJobsCountCacheKey includes taxonomy version 't1'", () => {
    const key = buildJobsCountCacheKey({
      version: "1",
      sourceVersion: "1",
      source: "all",
      category: "all",
      query: "backend engineer",
      location: "",
      skills: "",
      remote: "",
      jobType: "",
      experience: "",
      datePosted: "",
      department: "",
    });
    assert.ok(key.startsWith("jobs:count:t1:v1:sv1:"));
  });

  trackTest("Equivalent queries generate identical cache keys", () => {
    const key1 = buildJobsCacheKey({
      version: "2", sourceVersion: "2", source: "careers", category: "COMPANY_CAREER",
      query: "React Developer", location: "Bangalore", skills: "", remote: "false",
      jobType: "full-time", experience: "", datePosted: "", department: "",
      sortBy: "latest", order: "desc", page: 1, limit: 20,
    });
    const key2 = buildJobsCacheKey({
      version: "2", sourceVersion: "2", source: "careers", category: "COMPANY_CAREER",
      query: "react developer", location: "bangalore", skills: "", remote: "false",
      jobType: "full-time", experience: "", datePosted: "", department: "",
      sortBy: "latest", order: "desc", page: 1, limit: 20,
    });
    assert.strictEqual(key1, key2);
  });

  // ─── SUITE 3: OCCUPATION COLLISION & BOUNDARY SAFETY ──────────────────────
  console.log("[Suite 3] Testing Collision & Boundary Safety in Search Conditions...");

  trackTest("Profession-only query does not attach occupation title condition", () => {
    const res = buildTestJobsConditions("software engineering jobs");
    assert.strictEqual(res.parsedIntent?.occupation, null);
    assert.strictEqual(res.parsedIntent?.profession?.id, "software-engineering");
    const orClauses = (res.conditions.AND[0] as any).OR;
    assert.ok(orClauses.some((c: any) => c.department === "TECH"));
  });

  trackTest("Empty query does not produce AND conditions", () => {
    const res = buildTestJobsConditions("");
    assert.strictEqual(res.conditions.AND.length, 0);
  });

  console.log("============================================================");
  console.log(`ALL ${totalIntegrationTests} SEARCH INTENT INTEGRATION TESTS PASSED (100% GREEN)`);
  console.log("============================================================");
}

runSearchIntegrationTests();
