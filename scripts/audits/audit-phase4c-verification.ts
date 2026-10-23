/* eslint-disable */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { parseQueryIntent } from "@/lib/taxonomy/query-parser";
import { calculateQueryRelevance, calculateFinalRelevance } from "@/lib/taxonomy/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { dedupeDbJobs } from "@/lib/job-identity";
import { JOB_LIST_SELECT } from "@/lib/pipeline";
import { Prisma } from "@prisma/client";

const AUDIT_QUERIES = [
  "terraform devops",
  "machine learning specialist",
  "talent acquisition",
  "bookkeeping jobs",
  "principal engineer",
  "staff engineer",
  "backend or full stack engineer",
  "senior frontend react",
  "financial analyst",
  "backend engineer python django",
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

async function runQualityAudit() {
  console.log("================================================================================");
  console.log("PHASE 4C FINAL QUALITY & PRECISION AUDIT (10 REPRESENTATIVE QUERIES)");
  console.log("================================================================================\n");

  for (const q of AUDIT_QUERIES) {
    console.log(`\n================================================================================`);
    console.log(`QUERY: "${q}"`);
    console.log(`================================================================================`);

    const tIntent0 = performance.now();
    const intent = parseQueryIntent(q);
    const tIntent = performance.now() - tIntent0;

    const textOrConditions = buildPhase4CCandidateConditions(q, intent);

    const tDb0 = performance.now();
    const rawCandidates = await prisma.job.findMany({
      where: {
        isActive: true,
        OR: textOrConditions,
      },
      select: JOB_LIST_SELECT,
      take: 2000,
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    });
    const tDb = performance.now() - tDb0;

    const tDedupe0 = performance.now();
    const { unique: candidates } = dedupeDbJobs(rawCandidates);
    const tDedupe = performance.now() - tDedupe0;

    const tScore0 = performance.now();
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
        skills: job.skills,
        postedAtDate: job.postedAtDate,
        queryRelScore: queryRel.queryRelevanceScore,
        profileScore: suitability.suitabilityScore,
        finalScore: finalRel.finalScore,
        tier: queryRel.breakdown.occupationTier,
        occupationScore: queryRel.breakdown.occupationScore,
        skillScore: queryRel.breakdown.skillScore,
        seniorityScore: queryRel.breakdown.seniorityScore,
        penalties: queryRel.breakdown.mismatchPenalty,
        matchedSkills: queryRel.breakdown.matchedQuerySkills,
        relevanceBreakdown: queryRel.breakdown,
      };
    });

    scored.sort((a, b) => b.finalScore - a.finalScore || (b.postedAtDate ? new Date(b.postedAtDate).getTime() : 0) - (a.postedAtDate ? new Date(a.postedAtDate).getTime() : 0));
    const tScore = performance.now() - tScore0;

    console.log(`[Intent] Occ: ${intent.occupation?.name || (intent.occupations.map(o => o.name).join(", ") || "None")} | Sen: ${intent.seniority || "None"} | Skills: [${intent.skills.join(", ")}] | Residuals: [${intent.residualTerms.join(", ")}]`);
    console.log(`[Metrics] Candidates Fetched: ${rawCandidates.length} -> Deduped: ${candidates.length} | DB Latency: ${Math.round(tDb)}ms | Scoring Latency: ${Math.round(tScore)}ms`);
    console.log(`\n--- TOP 10 RANKED CANDIDATES ---`);

    const top10 = scored.slice(0, 10);
    top10.forEach((item, idx) => {
      console.log(`\n#${idx + 1}: "${item.title}" | Company: ${item.company}`);
      console.log(`   Posted: ${item.postedAtDate ? new Date(item.postedAtDate).toISOString().split("T")[0] : "N/A"}`);
      console.log(`   Skills: [${(item.skills || []).slice(0, 6).join(", ")}] | Matched Skills: [${(item.relevanceBreakdown.matchedQuerySkills || []).join(", ")}]`);
      console.log(`   Scores -> Final: ${item.finalScore} | QueryRel: ${item.queryRelScore} (Occ: +${item.occupationScore}, Skill: +${item.skillScore}, Sen: +${item.seniorityScore}, Pen: ${item.penalties}) | Profile: ${item.profileScore}`);
    });
  }

  // ---------------------------------------------------------------------------
  // EXPLAIN ANALYZE AUDIT
  // ---------------------------------------------------------------------------
  console.log("\n\n================================================================================");
  console.log("POSTGRESQL EXPLAIN (ANALYZE, BUFFERS) AUDIT");
  console.log("================================================================================");

  const explainQueries = [
    { name: "backend engineer", sql: `EXPLAIN (ANALYZE, BUFFERS) SELECT id, title, company, skills, department FROM jobs WHERE "isActive" = true AND ("title" ILIKE '%backend engineer%' OR "company" ILIKE '%backend engineer%' OR "title" ILIKE '%Software Engineer%' OR "skills" && ARRAY['backend engineer']::text[]) ORDER BY "postedAtDate" DESC LIMIT 2000;` },
    { name: "terraform devops", sql: `EXPLAIN (ANALYZE, BUFFERS) SELECT id, title, company, skills, department FROM jobs WHERE "isActive" = true AND ("title" ILIKE '%terraform devops%' OR "skills" && ARRAY['terraform','Terraform','TERRAFORM']::text[] OR ("title" ILIKE '%terraform%' AND "title" ILIKE '%devops%') OR ("description" ILIKE '%terraform%' AND "description" ILIKE '%devops%')) ORDER BY "postedAtDate" DESC LIMIT 2000;` },
    { name: "machine learning specialist", sql: `EXPLAIN (ANALYZE, BUFFERS) SELECT id, title, company, skills, department FROM jobs WHERE "isActive" = true AND ("title" ILIKE '%machine learning specialist%' OR "title" ILIKE '%Machine Learning Engineer%' OR "skills" && ARRAY['machine learning']::text[]) ORDER BY "postedAtDate" DESC LIMIT 2000;` },
  ];

  for (const eq of explainQueries) {
    console.log(`\n--- EXPLAIN for: "${eq.name}" ---`);
    try {
      const plan: any = await prisma.$queryRawUnsafe(eq.sql);
      plan.forEach((row: any) => console.log(row["QUERY PLAN"]));
    } catch (e: any) {
      console.log(`Explain query failed: ${e.message}`);
    }
  }
}

runQualityAudit().catch(console.error);
