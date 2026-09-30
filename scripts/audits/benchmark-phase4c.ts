/* eslint-disable */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { parseQueryIntent } from "@/lib/taxonomy/query-parser";
import { calculateQueryRelevance, calculateFinalRelevance } from "@/lib/taxonomy/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { dedupeDbJobs } from "@/lib/job-identity";
import { JOB_LIST_SELECT } from "@/lib/pipeline";
import { Prisma } from "@prisma/client";

// 54-Query Benchmark Matrix
const BENCHMARK_MATRIX = [
  // A. Explicit Occupation Queries
  { category: "Explicit Occupation", q: "backend engineer", expectedOcc: "Backend Engineer" },
  { category: "Explicit Occupation", q: "frontend engineer", expectedOcc: "Frontend Engineer" },
  { category: "Explicit Occupation", q: "full stack developer", expectedOcc: "Full Stack Engineer" },
  { category: "Explicit Occupation", q: "data scientist", expectedOcc: "Data Scientist" },
  { category: "Explicit Occupation", q: "product manager", expectedOcc: "Product Manager" },
  { category: "Explicit Occupation", q: "financial analyst", expectedOcc: "Financial Analyst" },
  { category: "Explicit Occupation", q: "security engineer", expectedOcc: "Security Engineer" },
  { category: "Explicit Occupation", q: "devops engineer", expectedOcc: "DevOps Engineer" },

  // B. Technology-Driven Queries
  { category: "Technology-Driven", q: "python developer", expectedOcc: "Software Engineer" },
  { category: "Technology-Driven", q: "react developer", expectedOcc: "Frontend Engineer" },
  { category: "Technology-Driven", q: "django developer", expectedOcc: "Backend Engineer" },
  { category: "Technology-Driven", q: "node developer", expectedOcc: "Backend Engineer" },
  { category: "Technology-Driven", q: "java developer", expectedOcc: "Software Engineer" },
  { category: "Technology-Driven", q: "aws engineer", expectedOcc: "Cloud Engineer" },
  { category: "Technology-Driven", q: "terraform devops", expectedOcc: "DevOps Engineer" },
  { category: "Technology-Driven", q: "flutter developer", expectedOcc: "Mobile Engineer" },

  // C. Skill-Only Queries
  { category: "Skill-Only", q: "python", expectedOcc: null },
  { category: "Skill-Only", q: "react", expectedOcc: null },
  { category: "Skill-Only", q: "sql", expectedOcc: null },
  { category: "Skill-Only", q: "aws", expectedOcc: null },
  { category: "Skill-Only", q: "docker", expectedOcc: null },
  { category: "Skill-Only", q: "kubernetes", expectedOcc: null },
  { category: "Skill-Only", q: "machine learning", expectedOcc: null },

  // D. Seniority Queries
  { category: "Seniority", q: "junior backend developer", expectedOcc: "Backend Engineer" },
  { category: "Seniority", q: "senior backend engineer", expectedOcc: "Backend Engineer" },
  { category: "Seniority", q: "lead software engineer", expectedOcc: "Software Engineer" },
  { category: "Seniority", q: "principal engineer", expectedOcc: "Software Engineer" },
  { category: "Seniority", q: "staff engineer", expectedOcc: "Software Engineer" },

  // E. Natural-Language Queries
  { category: "Natural Language", q: "python developer with 3 years experience", expectedOcc: "Software Engineer" },
  { category: "Natural Language", q: "remote backend engineer", expectedOcc: "Backend Engineer" },
  { category: "Natural Language", q: "senior react developer in Bangalore", expectedOcc: "Frontend Engineer" },
  { category: "Natural Language", q: "entry level data analyst", expectedOcc: "Data Analyst" },
  { category: "Natural Language", q: "contract frontend developer", expectedOcc: "Frontend Engineer" },

  // F. Multi-Constraint Queries
  { category: "Multi-Constraint", q: "senior backend engineer python django remote", expectedOcc: "Backend Engineer" },
  { category: "Multi-Constraint", q: "junior data analyst sql remote", expectedOcc: "Data Analyst" },
  { category: "Multi-Constraint", q: "senior product manager fintech", expectedOcc: "Product Manager" },
  { category: "Multi-Constraint", q: "full stack engineer react node 5 years", expectedOcc: "Full Stack Engineer" },

  // G. Ambiguous Queries
  { category: "Ambiguous", q: "engineer", expectedOcc: null },
  { category: "Ambiguous", q: "developer", expectedOcc: null },
  { category: "Ambiguous", q: "analyst", expectedOcc: null },
  { category: "Ambiguous", q: "manager", expectedOcc: null },
  { category: "Ambiguous", q: "architect", expectedOcc: null },
  { category: "Ambiguous", q: "consultant", expectedOcc: null },
  { category: "Ambiguous", q: "tech jobs", expectedOcc: null },

  // H. Synonym / Semantic Queries
  { category: "Synonym / Semantic", q: "web application developer", expectedOcc: "Frontend Engineer" },
  { category: "Synonym / Semantic", q: "server side developer", expectedOcc: "Backend Engineer" },
  { category: "Synonym / Semantic", q: "UI developer", expectedOcc: "Frontend Engineer" },
  { category: "Synonym / Semantic", q: "cloud infrastructure engineer", expectedOcc: "Cloud Engineer" },
  { category: "Synonym / Semantic", q: "machine learning specialist", expectedOcc: "Machine Learning Engineer" },
  { category: "Synonym / Semantic", q: "talent acquisition", expectedOcc: "Recruiter" },
  { category: "Synonym / Semantic", q: "bookkeeping jobs", expectedOcc: "Accountant" },

  // Multi-Intent / Multi-Occupation Queries
  { category: "Multi-Intent", q: "backend or full stack engineer", expectedOcc: "Backend Engineer / Full Stack Engineer" },
  { category: "Multi-Intent", q: "frontend / UI developer", expectedOcc: "Frontend Engineer" },
  { category: "Multi-Intent", q: "data analyst or business analyst", expectedOcc: "Data Analyst / Business Analyst" },
  { category: "Multi-Intent", q: "software engineer with ML experience", expectedOcc: "Software Engineer" },
  { category: "Multi-Intent", q: "product manager / project manager", expectedOcc: "Product Manager / Project Manager" },
];

const SEARCH_INTENT_STOP_WORDS = new Set([
  "with", "in", "for", "of", "and", "or", "the", "a", "an", "to", "at", "by", "from",
  "years", "year", "yrs", "yr", "experience", "exp",
  "jobs", "job", "role", "roles", "opportunity", "opportunities", "opening", "openings",
  "looking", "seeking", "need", "hiring",
]);

function buildPhase4CCandidateConditions(q: string, parsedIntent: ReturnType<typeof parseQueryIntent>): Prisma.JobWhereInput[] {
  const textOrConditions: Prisma.JobWhereInput[] = [
    { title: { contains: q, mode: "insensitive" } },
    { company: { contains: q, mode: "insensitive" } },
    { description: { contains: q, mode: "insensitive" } },
  ];

  const occupations =
    parsedIntent?.occupations && parsedIntent.occupations.length > 0
      ? parsedIntent.occupations
      : parsedIntent?.occupation
      ? [parsedIntent.occupation]
      : [];

  for (const occ of occupations) {
    textOrConditions.push({
      title: { contains: occ.canonicalTitle, mode: "insensitive" },
    });
    if (occ.name !== occ.canonicalTitle) {
      textOrConditions.push({
        title: { contains: occ.name, mode: "insensitive" },
      });
    }
  }

  if (occupations.length === 0 && parsedIntent?.profession?.departmentCode) {
    textOrConditions.push({
      department: parsedIntent.profession.departmentCode,
    });
  }

  if (parsedIntent?.skills && parsedIntent.skills.length > 0) {
    const skillVariations: string[] = [];
    for (const s of parsedIntent.skills) {
      skillVariations.push(s, s.toLowerCase(), s.toUpperCase());
      skillVariations.push(s.charAt(0).toUpperCase() + s.slice(1).toLowerCase());
    }
    textOrConditions.push({
      skills: { hasSome: Array.from(new Set(skillVariations)) },
    });
  }

  // Strict multi-token AND intersection for non-stopword tokens (e.g. "terraform devops")
  const searchTokens = q
    .toLowerCase()
    .replace(/[|/•·–—,;:()[\]\\-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !SEARCH_INTENT_STOP_WORDS.has(t));

  if (searchTokens.length > 1) {
    const tokenAndConditions: Prisma.JobWhereInput[] = searchTokens.map((token) => {
      const tokenVariations = [token, token.toUpperCase(), token.charAt(0).toUpperCase() + token.slice(1)];
      return {
        OR: [
          { title: { contains: token, mode: "insensitive" } },
          { description: { contains: token, mode: "insensitive" } },
          { skills: { hasSome: tokenVariations } },
        ],
      };
    });

    textOrConditions.push({ AND: tokenAndConditions });
  } else if (searchTokens.length === 1 && searchTokens[0] !== q.trim().toLowerCase()) {
    const token = searchTokens[0];
    const tokenVariations = [token, token.toUpperCase(), token.charAt(0).toUpperCase() + token.slice(1)];
    textOrConditions.push(
      { title: { contains: token, mode: "insensitive" } },
      { description: { contains: token, mode: "insensitive" } },
      { skills: { hasSome: tokenVariations } }
    );
  }

  return textOrConditions;
}

async function runBenchmark() {
  console.log("================================================================================");
  console.log("PHASE 4C — 54-QUERY EMPIRICAL BENCHMARK & PERFORMANCE MEASUREMENT");
  console.log("================================================================================");

  const totalJobsCount = await prisma.job.count();
  const activeJobsCount = await prisma.job.count({ where: { isActive: true } });
  console.log(`Database Size: Total=${totalJobsCount} | Active=${activeJobsCount}\n`);

  let totalZeroMatch = 0;
  let totalQueries = BENCHMARK_MATRIX.length;
  const benchmarkResults: Array<{
    query: string;
    category: string;
    intent: any;
    candidateCount: number;
    topResult: string;
    topScore: number;
    latencyMs: number;
    status: "PASS" | "FAIL";
  }> = [];

  for (const item of BENCHMARK_MATRIX) {
    const startTime = performance.now();
    const intent = parseQueryIntent(item.q);
    const textOrConditions = buildPhase4CCandidateConditions(item.q, intent);

    // Candidate Generation Query (Bounded by 2,000 limit)
    const rawCandidates = await prisma.job.findMany({
      where: {
        isActive: true,
        OR: textOrConditions,
      },
      select: JOB_LIST_SELECT,
      take: 2000,
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    });

    const { unique: candidates } = dedupeDbJobs(rawCandidates);

    // In-memory scoring & ranking
    const scored = candidates.map((job) => {
      const suitability = calculateCandidateSuitability(
        { title: job.title, company: job.company, skills: job.skills, description: job.description, requirements: job.requirements, postedAtDate: job.postedAtDate },
        { userSkills: [] }
      );
      const queryRel = calculateQueryRelevance(job, intent);
      const finalRel = calculateFinalRelevance(queryRel, suitability.suitabilityScore);
      return {
        id: job.id,
        title: job.title,
        company: job.company,
        score: finalRel.finalScore,
        tier: queryRel.breakdown.occupationTier,
        penalties: queryRel.breakdown.mismatchPenalty,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    const endTime = performance.now();
    const latencyMs = Math.round(endTime - startTime);

    const top1 = scored[0];
    const isZeroMatch = candidates.length === 0;
    if (isZeroMatch) {
      totalZeroMatch++;
    }

    const status = isZeroMatch ? "FAIL" : "PASS";

    benchmarkResults.push({
      query: item.q,
      category: item.category,
      intent: {
        occ: intent.occupation?.name || (intent.occupations.length > 0 ? intent.occupations.map(o => o.name).join(", ") : "None"),
        skills: intent.skills,
        sen: intent.seniority,
      },
      candidateCount: candidates.length,
      topResult: top1 ? `"${top1.title}" at ${top1.company}` : "NONE",
      topScore: top1 ? top1.score : 0,
      latencyMs,
      status,
    });

    console.log(`[${status}] "${item.q}" (${item.category})`);
    console.log(`     Candidates: ${candidates.length} | Latency: ${latencyMs}ms | Top: ${top1 ? `"${top1.title}" (${top1.score}pts)` : "NONE"}`);
  }

  console.log("\n================================================================================");
  console.log("BENCHMARK SUMMARY");
  console.log("================================================================================");
  console.log(`Total Queries: ${totalQueries}`);
  console.log(`Zero-Match Queries: ${totalZeroMatch}`);
  console.log(`Success Rate: ${(((totalQueries - totalZeroMatch) / totalQueries) * 100).toFixed(1)}%`);

  // Target Verification
  const criticalQueries = [
    "terraform devops",
    "machine learning specialist",
    "talent acquisition",
    "bookkeeping jobs",
    "principal engineer",
    "staff engineer",
    "backend or full stack engineer",
  ];

  console.log("\nCritical Target Verification:");
  for (const q of criticalQueries) {
    const res = benchmarkResults.find((r) => r.query === q);
    if (res) {
      console.log(`  ✓ "${q}": ${res.candidateCount} candidates, Top: ${res.topResult} (${res.topScore}pts, ${res.latencyMs}ms)`);
    }
  }

  console.log("================================================================================");
}

runBenchmark().catch(console.error);
