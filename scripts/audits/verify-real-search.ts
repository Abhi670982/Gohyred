import { prisma } from "@/lib/prisma";
import { parseQueryIntent } from "@/lib/taxonomy";
import { buildJobsCacheKey, buildJobsCountCacheKey } from "@/lib/jobs-cache";
import { Prisma } from "@prisma/client";
import { getActiveJobWhereClause } from "@/lib/job-freshness";

console.log("============================================================");
console.log("Phase 2L — Real-Data Search & Taxonomy Verification");
console.log("============================================================");

// ─── Query Condition Builders (Mirroring /api/jobs & /api/portal-jobs) ───────
function buildJobsConditions(q: string, extraFilters: { location?: string; remote?: string; jobType?: string } = {}) {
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

  if (extraFilters.location) {
    andConditions.push({
      OR: [
        { location: { contains: extraFilters.location, mode: "insensitive" } },
        { city: { contains: extraFilters.location, mode: "insensitive" } },
        { country: { contains: extraFilters.location, mode: "insensitive" } },
      ],
    });
  }

  if (extraFilters.remote === "true") {
    andConditions.push({
      OR: [
        { isRemote: true },
        { locationType: "remote" },
        { location: { contains: "remote", mode: "insensitive" } },
      ],
    });
  }

  andConditions.push(getActiveJobWhereClause());

  return { where: { AND: andConditions }, parsedIntent };
}

function buildLegacyRawConditions(q: string) {
  const andConditions: Prisma.JobWhereInput[] = [];
  if (q) {
    andConditions.push({
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { company: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  andConditions.push(getActiveJobWhereClause());
  return { where: { AND: andConditions } };
}

async function runRealDataVerification() {
  const totalDbJobs = await prisma.job.count({ where: getActiveJobWhereClause() });
  console.log(`Total Active Database Jobs: ${totalDbJobs}\n`);

  // ─── 1. REAL OCCUPATION SEARCH QUERIES ─────────────────────────────────────
  console.log("------------------------------------------------------------");
  console.log("1. Executing Real Occupation Search Queries against DB...");
  console.log("------------------------------------------------------------");

  const queryCategories: Record<string, string[]> = {
    "Software Engineering": [
      "backend engineer",
      "frontend developer",
      "full stack developer",
      "mobile developer",
      "software engineer",
    ],
    "Data & AI": [
      "data engineer",
      "data analyst",
      "data scientist",
      "machine learning engineer",
      "ai engineer",
    ],
    "Infrastructure & Cloud": [
      "devops engineer",
      "site reliability engineer",
      "cloud engineer",
    ],
    "Cybersecurity": [
      "security engineer",
      "security analyst",
    ],
    "Product & Management": [
      "product manager",
      "project manager",
      "program manager",
      "engineering manager",
    ],
    "Design & Creative": [
      "product designer",
      "graphic designer",
    ],
    "Sales & Solutions": [
      "account executive",
      "account manager",
      "business development representative",
      "sales engineer",
      "solutions engineer",
    ],
    "Human Resources": [
      "recruiter",
      "talent acquisition",
      "hr manager",
    ],
    "Finance & Accounting": [
      "financial analyst",
      "accountant",
    ],
    "Operations & Marketing": [
      "business analyst",
      "marketing manager",
    ],
  };

  const categoryResults: Record<string, any[]> = {};

  for (const [category, queries] of Object.entries(queryCategories)) {
    console.log(`\n▶ ${category}:`);
    categoryResults[category] = [];

    for (const q of queries) {
      const t0 = performance.now();
      const { where, parsedIntent } = buildJobsConditions(q);
      const count = await prisma.job.count({ where });
      const topJobs = await prisma.job.findMany({
        where,
        select: { id: true, title: true, company: true },
        take: 5,
        orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
      });
      const elapsedMs = Math.round(performance.now() - t0);

      categoryResults[category].push({
        query: q,
        occupationId: parsedIntent?.occupation?.id || null,
        professionId: parsedIntent?.profession?.id || null,
        count,
        elapsedMs,
        sampleTitles: topJobs.map((j) => j.title),
      });

      console.log(
        `  • "${q}" → Occ: ${parsedIntent?.occupation?.name || "none"} | Total: ${count} jobs (${elapsedMs}ms) | Top: [${topJobs.map((j) => `"${j.title}"`).slice(0, 2).join(", ")}]`
      );
    }
  }

  // ─── 2. HIGH-RISK COLLISION & LEAKAGE VERIFICATION ─────────────────────────
  console.log("\n------------------------------------------------------------");
  console.log("2. Verifying High-Risk Collisions & Title Leakage...");
  console.log("------------------------------------------------------------");

  const highRiskQueries = [
    "sales engineer",
    "solutions engineer",
    "account executive",
    "business analyst",
    "financial analyst",
    "customer success manager",
    "marketing manager",
    "executive assistant",
    "interior architect",
  ];

  for (const q of highRiskQueries) {
    const { where, parsedIntent } = buildJobsConditions(q);
    const count = await prisma.job.count({ where });
    const topJobs = await prisma.job.findMany({
      where,
      select: { id: true, title: true, company: true },
      take: 8,
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    });

    console.log(`\n• Query: "${q}" (Parsed Occupation: ${parsedIntent?.occupation?.name || "none"}, Profession: ${parsedIntent?.profession?.name || "none"})`);
    console.log(`  Count: ${count}`);
    console.log(`  Top Titles:`);
    for (const j of topJobs) {
      console.log(`    - ${j.title} (${j.company})`);
    }
  }

  // ─── 3. STACKED REAL-WORLD QUERIES ─────────────────────────────────────────
  console.log("\n------------------------------------------------------------");
  console.log("3. Testing Stacked Multi-Token Real-World Queries...");
  console.log("------------------------------------------------------------");

  const stackedQueries = [
    "senior backend engineer python",
    "senior frontend engineer react",
    "senior full stack developer javascript",
    "machine learning engineer python",
    "devops engineer aws",
    "mobile developer flutter",
    "senior data analyst sql",
    "senior product manager",
    "remote backend engineer",
    "full stack developer in Bangalore",
    "junior accountant",
    "marketing manager remote",
  ];

  for (const q of stackedQueries) {
    const { where, parsedIntent } = buildJobsConditions(q);
    const count = await prisma.job.count({ where });
    const topJobs = await prisma.job.findMany({
      where,
      select: { id: true, title: true, company: true },
      take: 5,
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    });

    console.log(
      `• "${q}"\n  Intent: Occ=${parsedIntent?.occupation?.name || "none"}, Seniority=${parsedIntent?.seniority || "none"}, Skills=[${parsedIntent?.skills.join(", ") || ""}], WorkMode=${parsedIntent?.workMode || "none"}\n  Total: ${count} jobs | Sample: [${topJobs.map((j) => `"${j.title}"`).slice(0, 3).join(", ")}]`
    );
  }

  // ─── 4. BEFORE VS AFTER COMPARISON ─────────────────────────────────────────
  console.log("\n------------------------------------------------------------");
  console.log("4. Comparing Taxonomy-Aware vs Legacy Raw Free-Text Search...");
  console.log("------------------------------------------------------------");

  const comparisonQueries = [
    "backend engineer",
    "frontend developer",
    "data scientist",
    "sales engineer",
    "account executive",
    "business analyst",
    "marketing manager",
    "senior backend engineer python",
  ];

  for (const q of comparisonQueries) {
    const legacy = buildLegacyRawConditions(q);
    const taxonomy = buildJobsConditions(q);

    const [legacyCount, taxonomyCount] = await Promise.all([
      prisma.job.count({ where: legacy.where }),
      prisma.job.count({ where: taxonomy.where }),
    ]);

    console.log(
      `• "${q}": Legacy Count = ${legacyCount} | Taxonomy Count = ${taxonomyCount} (Gain: +${taxonomyCount - legacyCount})`
    );
  }

  // ─── 5. CACHE DETERMINISM & SORTING / PAGINATION ───────────────────────────
  console.log("\n------------------------------------------------------------");
  console.log("5. Testing Cache Keys, Sorting & Pagination Consistency...");
  console.log("------------------------------------------------------------");

  const k1 = buildJobsCacheKey({
    version: "1", sourceVersion: "1", source: "all", category: "all",
    query: "backend engineer", location: "", skills: "", remote: "",
    jobType: "", experience: "", datePosted: "", department: "",
    sortBy: "latest", order: "desc", page: 1, limit: 20,
  });

  const k2 = buildJobsCacheKey({
    version: "1", sourceVersion: "1", source: "all", category: "all",
    query: "backend engineer", location: "", skills: "", remote: "",
    jobType: "", experience: "", datePosted: "", department: "",
    sortBy: "latest", order: "desc", page: 2, limit: 20,
  });

  const k3 = buildJobsCacheKey({
    version: "1", sourceVersion: "1", source: "all", category: "all",
    query: "backend engineer", location: "", skills: "", remote: "",
    jobType: "", experience: "", datePosted: "", department: "",
    sortBy: "oldest", order: "asc", page: 1, limit: 20,
  });

  console.log(`• Cache Key Page 1: ${k1}`);
  console.log(`• Cache Key Page 2: ${k2}`);
  console.log(`• Cache Key Oldest: ${k3}`);

  console.log("\n============================================================");
  console.log("REAL-DATA VERIFICATION COMPLETE");
  console.log("============================================================");
}

runRealDataVerification().catch((err) => {
  console.error("❌ Real Data Verification Failed:", err);
  process.exit(1);
});
