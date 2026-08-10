import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { companies as SEARCH_URL_COMPANIES } from "../src/lib/jobs/companySearchUrls";

async function getCrawledCareersList() {
  console.log("=================================================");
  console.log(" CRAWLED COMPANY CAREER SITES AUDIT REPORT");
  console.log("=================================================\n");

  // 1. Companies with source="careers" jobs in PostgreSQL
  const careersJobsGrouped = await prisma.job.groupBy({
    by: ["company", "sourceProvider"],
    where: { source: "careers" },
    _count: { id: true },
  });

  const activeCareersJobsGrouped = await prisma.job.groupBy({
    by: ["company"],
    where: { source: "careers", isActive: true },
    _count: { id: true },
  });

  const activeMap = new Map(activeCareersJobsGrouped.map(g => [g.company.toLowerCase(), g._count.id]));

  console.log("-------------------------------------------------");
  console.log(" 1. COMPANIES WITH 'careers' JOBS IN DATABASE:");
  console.log("-------------------------------------------------");

  const dbList = careersJobsGrouped.map(g => ({
    company: g.company,
    provider: g.sourceProvider || "ATS Direct",
    totalJobs: g._count.id,
    activeJobs: activeMap.get(g.company.toLowerCase()) || 0,
  }));

  console.table(dbList);

  // 2. Verified ATS Companies Configured in Code (companySearchUrls.ts)
  const atsConfigured = SEARCH_URL_COMPANIES.filter(c => c.enabled !== false && c.atsType !== "unknown");

  console.log("\n-------------------------------------------------");
  console.log(` 2. VERIFIED ATS COMPANIES CONFIGURED IN CRAWLER ENGINE (${atsConfigured.length} Total):`);
  console.log("-------------------------------------------------");

  const atsSummary = atsConfigured.map(c => ({
    company: c.company,
    atsType: c.atsType,
    slug: c.slug || c.id,
    priority: c.priority,
    category: c.category || "Tech",
    careersUrl: c.careersUrl,
  }));

  console.table(atsSummary.slice(0, 30)); // Print first batch

  // 3. Database Company Records (prisma.company) with Crawl Status
  const dbCompanies = await prisma.company.findMany({
    where: { isEnabled: true },
    select: { name: true, crawlStatus: true, jobsFound: true, lastSync: true, careerUrl: true },
    take: 50,
  });

  console.log("\n-------------------------------------------------");
  console.log(` 3. SAMPLE DB COMPANY RECORDS WITH CRAWL STATUS (prisma.company):`);
  console.log("-------------------------------------------------");
  console.table(dbCompanies.slice(0, 20));
}

getCrawledCareersList()
  .catch((err) => console.error("Audit error:", err))
  .finally(async () => await prisma.$disconnect());
