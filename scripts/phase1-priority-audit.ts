import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function fullPhase1Audit() {
  console.log("=================================================================");
  console.log(" PHASE 1: PRIORITY COMPANY CAREERS — FULL READ-ONLY AUDIT REPORT");
  console.log("=================================================================\n");

  // -----------------------------------------------------------
  // SECTION A: Overall job database stats
  // -----------------------------------------------------------
  const [totalJobs, totalActive, totalInactive, totalCareers, totalActiveCareers] = await Promise.all([
    prisma.job.count(),
    prisma.job.count({ where: { isActive: true } }),
    prisma.job.count({ where: { isActive: false } }),
    prisma.job.count({ where: { source: "careers" } }),
    prisma.job.count({ where: { source: "careers", isActive: true } }),
  ]);

  console.log("A. DATABASE OVERVIEW");
  console.log("--------------------");
  console.log(`Total jobs in DB:              ${totalJobs}`);
  console.log(`Total active jobs:             ${totalActive}`);
  console.log(`Total inactive jobs:           ${totalInactive}`);
  console.log(`Total careers-source jobs:     ${totalCareers}`);
  console.log(`Active careers-source jobs:    ${totalActiveCareers}`);

  // -----------------------------------------------------------
  // SECTION B: Priority company audit (30 companies)
  // -----------------------------------------------------------
  const priorityCompanies = [
    { rank: 1,  name: "Google",            aliases: ["Google", "Google LLC", "Google India", "Google Careers", "Alphabet"] },
    { rank: 2,  name: "Microsoft",         aliases: ["Microsoft", "Microsoft Corporation", "Microsoft India"] },
    { rank: 3,  name: "Amazon",            aliases: ["Amazon", "Amazon.com", "Amazon Web Services", "AWS", "Amazon India", "Amazon Development Centre"] },
    { rank: 4,  name: "Apple",             aliases: ["Apple", "Apple Inc", "Apple India"] },
    { rank: 5,  name: "Meta",              aliases: ["Meta", "Meta Platforms", "Facebook", "Meta Platforms Inc"] },
    { rank: 6,  name: "Adobe",             aliases: ["Adobe", "Adobe Inc", "Adobe Systems", "Adobe India"] },
    { rank: 7,  name: "Salesforce",        aliases: ["Salesforce", "Salesforce.com", "Salesforce India"] },
    { rank: 8,  name: "Oracle",            aliases: ["Oracle", "Oracle Corporation", "Oracle India"] },
    { rank: 9,  name: "IBM",               aliases: ["IBM", "IBM India", "International Business Machines"] },
    { rank: 10, name: "NVIDIA",            aliases: ["NVIDIA", "Nvidia", "NVIDIA Corporation"] },
    { rank: 11, name: "SAP",               aliases: ["SAP", "SAP SE", "SAP India", "SAP Labs"] },
    { rank: 12, name: "Cisco",             aliases: ["Cisco", "Cisco Systems", "Cisco Systems Inc", "Cisco India"] },
    { rank: 13, name: "Intel",             aliases: ["Intel", "Intel Corporation", "Intel India"] },
    { rank: 14, name: "Qualcomm",          aliases: ["Qualcomm", "Qualcomm Inc", "Qualcomm India"] },
    { rank: 15, name: "JPMorgan Chase",    aliases: ["JPMorgan", "JPMorgan Chase", "JP Morgan", "JPMorgan Chase & Co", "J.P. Morgan"] },
    { rank: 16, name: "Goldman Sachs",     aliases: ["Goldman Sachs", "Goldman", "Goldman Sachs Group", "Goldman Sachs India"] },
    { rank: 17, name: "Accenture",         aliases: ["Accenture", "Accenture India", "Accenture plc", "Accenture in India"] },
    { rank: 18, name: "Deloitte",          aliases: ["Deloitte", "Deloitte India", "Deloitte USI", "Deloitte Touche"] },
    { rank: 19, name: "EY",                aliases: ["EY", "Ernst & Young", "Ernst and Young", "EY GDS", "EY India"] },
    { rank: 20, name: "PwC",               aliases: ["PwC", "PricewaterhouseCoopers", "PricewaterhouseCoopers India"] },
    { rank: 21, name: "KPMG",              aliases: ["KPMG", "KPMG India"] },
    { rank: 22, name: "TCS",               aliases: ["TCS", "Tata Consultancy Services"] },
    { rank: 23, name: "Infosys",           aliases: ["Infosys", "Infosys Ltd", "Infosys Limited"] },
    { rank: 24, name: "Wipro",             aliases: ["Wipro", "Wipro Ltd", "Wipro Limited"] },
    { rank: 25, name: "HCLTech",           aliases: ["HCLTech", "HCL", "HCL Technologies", "HCL Tech"] },
    { rank: 26, name: "Tech Mahindra",     aliases: ["Tech Mahindra", "TechMahindra"] },
    { rank: 27, name: "Cognizant",         aliases: ["Cognizant", "Cognizant Technology Solutions", "CTS"] },
    { rank: 28, name: "Capgemini",         aliases: ["Capgemini", "Capgemini India"] },
    { rank: 29, name: "LTIMindtree",       aliases: ["LTIMindtree", "LTI Mindtree", "LTI", "Mindtree"] },
    { rank: 30, name: "Flipkart",          aliases: ["Flipkart", "Flipkart India", "Flipkart Internet"] },
  ];

  console.log("\n\nB. PRIORITY COMPANY AUDIT (30 COMPANIES)");
  console.log("-----------------------------------------");

  for (const comp of priorityCompanies) {
    const orCond = comp.aliases.map(a => ({ company: { contains: a, mode: "insensitive" as const } }));

    const allTotal = await prisma.job.count({ where: { OR: orCond } });
    const allActive = await prisma.job.count({ where: { OR: orCond, isActive: true } });
    const careersTotal = await prisma.job.count({ where: { OR: orCond, source: "careers" } });
    const careersActive = await prisma.job.count({ where: { OR: orCond, source: "careers", isActive: true } });
    const rankSet = await prisma.job.count({ where: { OR: orCond, NOT: { priorityRank: 999 } } });

    const sourceDist = await prisma.job.groupBy({
      by: ["source"],
      where: { OR: orCond },
      _count: { id: true },
    });

    const sources = sourceDist.map(s => `${s.source}(${s._count.id})`).join(", ") || "none";

    console.log(`\n#${comp.rank} ${comp.name}`);
    console.log(`  All jobs (total/active):   ${allTotal} / ${allActive}`);
    console.log(`  Careers source (total/active): ${careersTotal} / ${careersActive}`);
    console.log(`  priorityRank < 999:        ${rankSet}`);
    console.log(`  Sources: ${sources}`);
  }

  // -----------------------------------------------------------
  // SECTION C: Okta duplicate investigation (no raw SQL)
  // -----------------------------------------------------------
  console.log("\n\nC. OKTA DATA QUALITY INVESTIGATION");
  console.log("------------------------------------");

  const oktaTotal = await prisma.job.count({ where: { company: { contains: "okta", mode: "insensitive" } } });
  const oktaActive = await prisma.job.count({ where: { company: { contains: "okta", mode: "insensitive" }, isActive: true } });
  const oktaBySource = await prisma.job.groupBy({
    by: ["source", "sourceProvider"],
    where: { company: { contains: "okta", mode: "insensitive" } },
    _count: { id: true },
  });

  console.log(`Okta Total Jobs:  ${oktaTotal}`);
  console.log(`Okta Active Jobs: ${oktaActive}`);
  console.log(`Okta by source+provider:`);
  oktaBySource.forEach(r => console.log(`  source=${r.source} provider=${r.sourceProvider}: ${r._count.id} jobs`));

  // Check for jobs with same title + company + location (potential dupes)
  const oktaSample = await prisma.job.findMany({
    where: { company: { contains: "okta", mode: "insensitive" } },
    select: { id: true, title: true, location: true, source: true, sourceProvider: true, applyUrl: true, dedupeHash: true, isActive: true },
    take: 10,
    orderBy: { createdAt: "desc" },
  });
  console.log(`\nOkta Sample Jobs (latest 10):`);
  oktaSample.forEach(j => console.log(`  [${j.isActive ? "ACTIVE" : "inactive"}] ${j.title.slice(0, 50)} | ${j.location} | ${j.source}/${j.sourceProvider}`));

  const nullHashOkta = await prisma.job.count({ where: { company: { contains: "okta", mode: "insensitive" }, dedupeHash: null } });
  console.log(`\nOkta jobs with NULL dedupeHash: ${nullHashOkta}`);

  // Check distinct dedupeHashes
  const distinctHashes = await prisma.job.findMany({
    where: { company: { contains: "okta", mode: "insensitive" }, dedupeHash: { not: null } },
    select: { dedupeHash: true },
    distinct: ["dedupeHash"],
  });
  console.log(`Okta distinct dedupeHashes: ${distinctHashes.length}`);
  const dupeRatio = oktaTotal > 0 ? ((oktaTotal - distinctHashes.length) / oktaTotal * 100).toFixed(1) : "0.0";
  console.log(`Potential hash duplicates: ${oktaTotal - distinctHashes.length} (${dupeRatio}% of total Okta jobs)`);

  // -----------------------------------------------------------
  // SECTION D: All careers-source companies currently in DB
  // -----------------------------------------------------------
  console.log("\n\nD. ALL COMPANIES WITH source='careers' JOBS IN DATABASE");
  console.log("---------------------------------------------------------");
  const careersCompanies = await prisma.job.groupBy({
    by: ["company"],
    where: { source: "careers" },
    _count: { id: true },
    orderBy: { _count: { id: "desc" } },
  });

  const careersActiveArr = await prisma.job.groupBy({
    by: ["company"],
    where: { source: "careers", isActive: true },
    _count: { id: true },
  });
  const careersActiveMap = new Map(careersActiveArr.map(g => [g.company.toLowerCase(), g._count.id]));

  console.log(`Total distinct companies with careers jobs: ${careersCompanies.length}`);
  console.log();
  careersCompanies.forEach((c, i) => {
    const active = careersActiveMap.get(c.company.toLowerCase()) || 0;
    console.log(`${(i + 1).toString().padEnd(4)}${c.company.slice(0, 38).padEnd(40)} Total: ${c._count.id.toString().padEnd(8)} Active: ${active}`);
  });

  // -----------------------------------------------------------
  // SECTION E: priorityRank distribution
  // -----------------------------------------------------------
  console.log("\n\nE. PRIORITYRANK DISTRIBUTION IN DATABASE");
  console.log("-----------------------------------------");
  const rankDist = await prisma.job.groupBy({
    by: ["priorityRank"],
    _count: { id: true },
    orderBy: { priorityRank: "asc" },
  });
  rankDist.forEach(r => {
    if (r.priorityRank !== 999) {
      console.log(`  priorityRank = ${r.priorityRank.toString().padEnd(4)}: ${r._count.id} jobs`);
    }
  });
  const rank999 = rankDist.find(r => r.priorityRank === 999);
  if (rank999) console.log(`  priorityRank = 999 (non-priority): ${rank999._count.id} jobs`);

  console.log("\n=================================================================");
  console.log(" AUDIT COMPLETE");
  console.log("=================================================================");
}

fullPhase1Audit()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
