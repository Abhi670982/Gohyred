import { prisma } from "@/lib/prisma";
import { parseQueryIntent } from "@/lib/taxonomy/query-parser";
import { calculateQueryRelevance, calculateFinalRelevance } from "@/lib/taxonomy/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { dedupeDbJobs } from "@/lib/job-identity";
import { JOB_LIST_SELECT } from "@/lib/pipeline";

const BENCHMARK_QUERIES = [
  "backend",
  "frontend developer",
  "full stack",
  "software engineer",
  "data engineer",
  "data analyst",
  "data scientist",
  "ML engineer",
  "DevOps",
  "SRE",
  "security engineer",
  "product manager",
  "project manager",
  "account executive",
  "sales engineer",
  "recruiter",
  "financial analyst",
  "accountant",
  "business analyst",
  "marketing manager",
  // Stacked queries
  "senior backend python",
  "senior frontend react",
  "senior fullstack javascript",
  "ML python",
  "DevOps AWS",
  "senior data analyst SQL",
  "senior product manager",
  "junior accountant",
];

async function runRealDataValidation() {
  console.log("============================================================");
  console.log("Phase 3C — Real-Data Search Relevance & Performance Validation");
  console.log("============================================================");

  // Measure candidate pool scoring performance on 2,000 real database jobs
  console.log("\n[1] Performance Benchmark: In-Memory Scoring on 2,000 Candidate Jobs...");
  const tFetch0 = performance.now();
  const allJobs = await prisma.job.findMany({
    select: JOB_LIST_SELECT,
    take: 2000,
    orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
  });
  const fetchTime = performance.now() - tFetch0;
  console.log(`   - Fetched ${allJobs.length} candidate jobs from DB in ${fetchTime.toFixed(1)}ms`);

  const { unique: deduped } = dedupeDbJobs(allJobs);
  console.log(`   - Deduplicated to ${deduped.length} canonical jobs`);

  const sampleIntent = parseQueryIntent("senior backend engineer python");
  const sampleUserSkills = ["Python", "Django", "AWS"];

  const tScore0 = performance.now();
  const scoredSample = deduped.map((job) => {
    const suitability = calculateCandidateSuitability(
      { title: job.title, company: job.company, skills: job.skills, description: job.description, requirements: job.requirements, postedAtDate: job.postedAtDate },
      { userSkills: sampleUserSkills }
    );
    const queryRel = calculateQueryRelevance(job, sampleIntent);
    const finalRel = calculateFinalRelevance(queryRel, suitability.suitabilityScore);
    return { ...job, finalScore: finalRel.finalScore, queryScore: queryRel.queryRelevanceScore };
  });
  const scoreTime = performance.now() - tScore0;
  console.log(`   - Scored all ${deduped.length} candidates in ${scoreTime.toFixed(2)}ms (${(scoreTime / deduped.length * 1000).toFixed(1)}µs / candidate)`);

  console.log("\n[2] Real Search Query Intent & Ranking Inspections:");

  for (const q of BENCHMARK_QUERIES) {
    const intent = parseQueryIntent(q);
    const scored = deduped.map((job) => {
      const suitability = calculateCandidateSuitability(
        { title: job.title, company: job.company, skills: job.skills, description: job.description, requirements: job.requirements, postedAtDate: job.postedAtDate },
        { userSkills: [] } // Anonymous baseline
      );
      const queryRel = calculateQueryRelevance(job, intent);
      const finalRel = calculateFinalRelevance(queryRel, suitability.suitabilityScore);
      return {
        id: job.id,
        title: job.title,
        skills: (job.skills || []).slice(0, 3),
        score: finalRel.finalScore,
        tier: queryRel.breakdown.occupationTier,
        mismatchPenalty: queryRel.breakdown.mismatchPenalty,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    const top3 = scored.slice(0, 3);
    const topSummary = top3.map((j) => `"${j.title}" (${j.score}pts, ${j.tier})`).join(" | ");

    console.log(`   🔎 Query: "${q}"`);
    console.log(`      Intent: Occ=${intent.occupation?.name ?? "None"}, Sen=${intent.seniority ?? "None"}, Skills=[${intent.skills.join(",")}]`);
    console.log(`      Top: ${topSummary}`);
  }

  console.log("\n============================================================");
  console.log("✅ REAL DATA RELEVANCE VALIDATION COMPLETE");
  console.log("============================================================");
  await prisma.$disconnect();
}

runRealDataValidation().catch((err) => {
  console.error("❌ Validation error:", err);
  process.exit(1);
});
