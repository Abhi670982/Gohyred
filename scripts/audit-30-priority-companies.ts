import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { companies as SEARCH_URL_COMPANIES } from "../src/lib/jobs/companySearchUrls";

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

async function runFullAudit() {
  console.log("=================================================");
  console.log(" PHASE 1 — FULL AUDIT OF 30 PRIORITY COMPANIES");
  console.log("=================================================\n");

  for (const comp of PRIORITY_COMPANIES) {
    const searchConfig = SEARCH_URL_COMPANIES.find(c => 
      c.company.toLowerCase() === comp.canonical.toLowerCase() ||
      comp.aliases.some(a => a.toLowerCase() === c.company.toLowerCase())
    );

    const dbCompanies = await prisma.company.findMany({
      where: {
        OR: comp.aliases.map(a => ({ name: { contains: a, mode: "insensitive" } }))
      }
    });

    const aliasJobConditions = comp.aliases.map(a => ({
      company: { contains: a, mode: "insensitive" as const }
    }));

    const totalJobsInDb = await prisma.job.count({
      where: { OR: aliasJobConditions }
    });

    const activeJobsInDb = await prisma.job.count({
      where: { OR: aliasJobConditions, isActive: true }
    });

    const careersJobsInDb = await prisma.job.count({
      where: { OR: aliasJobConditions, source: "careers" }
    });

    const activeCareersJobsInDb = await prisma.job.count({
      where: { OR: aliasJobConditions, source: "careers", isActive: true }
    });

    const sampleJob = await prisma.job.findFirst({
      where: { OR: aliasJobConditions },
      select: { company: true, source: true, sourceProvider: true, applyUrl: true }
    });

    console.log(
      `Rank #${comp.rank.toString().padStart(2)}: ${comp.canonical.padEnd(25)} | Config: ${searchConfig ? searchConfig.atsType : "None"} | DB Companies: ${dbCompanies.length} | DB Jobs Total: ${totalJobsInDb} (Active: ${activeJobsInDb}) | Careers Jobs: ${careersJobsInDb} (Active: ${activeCareersJobsInDb}) | Sample: "${sampleJob?.company || 'N/A'}"`
    );
  }
}

runFullAudit()
  .catch((err) => console.error("Audit error:", err))
  .finally(async () => await prisma.$disconnect());
