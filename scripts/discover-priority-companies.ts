import "dotenv/config";
import { prisma } from "../src/lib/prisma";

const PRIORITY_COMPANIES = [
  { rank: 1, canonical: "Google", aliases: ["Google", "Google LLC", "Alphabet", "Google India"] },
  { rank: 2, canonical: "Microsoft", aliases: ["Microsoft", "Microsoft Corporation", "Microsoft India"] },
  { rank: 3, canonical: "Amazon", aliases: ["Amazon", "Amazon.com", "AWS", "Amazon Development Centre", "Amazon India"] },
  { rank: 4, canonical: "Apple", aliases: ["Apple", "Apple Inc", "Apple India"] },
  { rank: 5, canonical: "Meta", aliases: ["Meta", "Facebook", "Meta Platforms"] },
  { rank: 6, canonical: "Adobe", aliases: ["Adobe", "Adobe Systems"] },
  { rank: 7, canonical: "Salesforce", aliases: ["Salesforce", "Salesforce.com"] },
  { rank: 8, canonical: "Oracle", aliases: ["Oracle", "Oracle Corporation", "Oracle India"] },
  { rank: 9, canonical: "IBM", aliases: ["IBM", "IBM India", "International Business Machines"] },
  { rank: 10, canonical: "NVIDIA", aliases: ["NVIDIA", "Nvidia Corporation"] },
  { rank: 11, canonical: "SAP", aliases: ["SAP", "SAP Labs", "SAP SE"] },
  { rank: 12, canonical: "Cisco", aliases: ["Cisco", "Cisco Systems"] },
  { rank: 13, canonical: "Intel", aliases: ["Intel", "Intel Corporation"] },
  { rank: 14, canonical: "Qualcomm", aliases: ["Qualcomm", "Qualcomm India"] },
  { rank: 15, canonical: "JPMorgan Chase", aliases: ["JPMorgan Chase", "JPMorgan", "J.P. Morgan", "JP Morgan"] },
  { rank: 16, canonical: "Goldman Sachs", aliases: ["Goldman Sachs"] },
  { rank: 17, canonical: "Accenture", aliases: ["Accenture", "Accenture India"] },
  { rank: 18, canonical: "Deloitte", aliases: ["Deloitte", "Deloitte USI", "Deloitte India"] },
  { rank: 19, canonical: "EY", aliases: ["EY", "Ernst & Young", "EY GDS"] },
  { rank: 20, canonical: "PwC", aliases: ["PwC", "PricewaterhouseCoopers"] },
  { rank: 21, canonical: "KPMG", aliases: ["KPMG", "KPMG India"] },
  { rank: 22, canonical: "TCS", aliases: ["Tata Consultancy Services", "TCS"] },
  { rank: 23, canonical: "Infosys", aliases: ["Infosys", "Infosys Limited"] },
  { rank: 24, canonical: "Wipro", aliases: ["Wipro", "Wipro Limited"] },
  { rank: 25, canonical: "HCLTech", aliases: ["HCLTech", "HCL Technologies", "HCL"] },
  { rank: 26, canonical: "Tech Mahindra", aliases: ["Tech Mahindra"] },
  { rank: 27, canonical: "Cognizant", aliases: ["Cognizant", "Cognizant Technology Solutions", "CTS"] },
  { rank: 28, canonical: "Capgemini", aliases: ["Capgemini"] },
  { rank: 29, canonical: "LTIMindtree", aliases: ["LTIMindtree", "LTI", "Mindtree"] },
  { rank: 30, canonical: "Flipkart", aliases: ["Flipkart", "Flipkart Internet"] },
];

async function discover() {
  console.log("=================================================");
  console.log(" PHASE 1 — PRIORITY COMPANIES DISCOVERY DIAGNOSTIC");
  console.log("=================================================\n");

  const configuredCompanies = await prisma.company.findMany();
  console.log(`Configured Company Records in DB (prisma.company): ${configuredCompanies.length}`);
  for (const c of configuredCompanies) {
    console.log(`  - DB Company: "${c.name}" | Enabled: ${c.isEnabled} | URL: ${c.careerUrl}`);
  }

  console.log("\n-------------------------------------------------");
  console.log(" SEARCHING JOB RECORDS FOR THE 30 PRIORITY COMPANIES:");
  console.log("-------------------------------------------------\n");

  const results: any[] = [];

  for (const comp of PRIORITY_COMPANIES) {
    const aliasConditions = comp.aliases.map((alias) => ({
      company: { contains: alias, mode: "insensitive" as const },
    }));

    const totalJobs = await prisma.job.count({
      where: { OR: aliasConditions },
    });

    const activeJobs = await prisma.job.count({
      where: { OR: aliasConditions, isActive: true },
    });

    const careersJobs = await prisma.job.count({
      where: { OR: aliasConditions, source: "careers" },
    });

    const activeCareersJobs = await prisma.job.count({
      where: { OR: aliasConditions, source: "careers", isActive: true },
    });

    // Sample distinct company names in DB
    const sampleJobs = await prisma.job.findMany({
      where: { OR: aliasConditions },
      select: { company: true, source: true, sourceProvider: true, applyUrl: true },
      take: 5,
    });

    const distinctCompanyNames = Array.from(new Set(sampleJobs.map((j) => j.company)));
    const providersUsed = Array.from(new Set(sampleJobs.map((j) => j.sourceProvider || j.source).filter(Boolean)));

    results.push({
      rank: comp.rank,
      canonical: comp.canonical,
      totalJobs,
      activeJobs,
      careersJobs,
      activeCareersJobs,
      distinctCompanyNames,
      providersUsed,
    });

    console.log(
      `#${comp.rank.toString().padStart(2)} ${comp.canonical.padEnd(28)} | Total: ${totalJobs.toString().padStart(4)} | Active: ${activeJobs.toString().padStart(4)} | Careers: ${careersJobs.toString().padStart(4)} | Active Careers: ${activeCareersJobs.toString().padStart(4)} | Variations: ${distinctCompanyNames.join(", ") || "None"}`
    );
  }

  console.log("\n=================================================");
  console.log(" SUMMARY & DISCOVERY COMPLETE");
  console.log("=================================================");
}

discover()
  .catch((err) => console.error("Discovery error:", err))
  .finally(async () => await prisma.$disconnect());
