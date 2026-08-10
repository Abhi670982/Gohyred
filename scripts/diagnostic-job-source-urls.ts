import "dotenv/config";
import { prisma } from "../src/lib/prisma";

const KNOWN_PORTAL_DOMAINS: Record<string, string[]> = {
  linkedin: ["linkedin.com", "lnkd.in"],
  wellfound: ["wellfound.com", "angel.co"],
  indeed: ["indeed.com", "indeed.co.in"],
  internshala: ["internshala.com"],
  naukri: ["naukri.com"],
  foundit: ["foundit.in", "foundit.com", "monsterindia.com"],
};

function getDomain(urlStr?: string | null): string | null {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr.startsWith("http") ? urlStr : `https://${urlStr}`);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function isHomepage(urlStr?: string | null): boolean {
  if (!urlStr) return false;
  try {
    const u = new URL(urlStr.startsWith("http") ? urlStr : `https://${urlStr}`);
    const pathname = u.pathname.replace(/\/+$/, "");
    if (pathname === "" || pathname === "/jobs" || pathname === "/job" || pathname === "/careers") {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function runDiagnostic() {
  console.log("=================================================");
  console.log("  READ-ONLY JOB SOURCE INTEGRITY DIAGNOSTIC      ");
  console.log("=================================================\n");

  const totalJobs = await prisma.job.count();
  const totalPortalJobs = await prisma.portalJob.count();
  console.log(`Total Job records in 'jobs' table: ${totalJobs}`);
  console.log(`Total PortalJob records in 'portal_jobs' table: ${totalPortalJobs}\n`);

  const allJobs = await prisma.job.findMany({
    select: {
      id: true,
      title: true,
      company: true,
      source: true,
      sourceCategory: true,
      applyUrl: true,
      sourceUrl: true,
      isActive: true,
    },
  });

  const sourceCounts: Record<string, number> = {};
  const homepageCountPerSource: Record<string, number> = {};
  const missingUrlCountPerSource: Record<string, number> = {};
  const careersPortalMismatch: Record<string, number> = {};
  const sourceMismatches: Record<string, number> = {};

  for (const job of allJobs) {
    const src = (job.source || "unknown").toLowerCase();
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;

    const targetUrl = job.applyUrl || job.sourceUrl;
    if (!targetUrl) {
      missingUrlCountPerSource[src] = (missingUrlCountPerSource[src] || 0) + 1;
      continue;
    }

    if (isHomepage(targetUrl)) {
      homepageCountPerSource[src] = (homepageCountPerSource[src] || 0) + 1;
    }

    const domain = getDomain(targetUrl);
    if (!domain) continue;

    // Check if job is labeled "careers" but URL points to a known portal
    if (src === "careers") {
      for (const [portal, domains] of Object.entries(KNOWN_PORTAL_DOMAINS)) {
        if (domains.some(d => domain === d || domain.endsWith(`.${d}`))) {
          careersPortalMismatch[portal] = (careersPortalMismatch[portal] || 0) + 1;
          break;
        }
      }
    } else {
      // Check if source matches domain
      let matchedAny = false;
      const expectedDomains = KNOWN_PORTAL_DOMAINS[src];
      if (expectedDomains) {
        if (expectedDomains.some(d => domain === d || domain.endsWith(`.${d}`))) {
          matchedAny = true;
        } else {
          // Find actual domain's portal
          for (const [portal, domains] of Object.entries(KNOWN_PORTAL_DOMAINS)) {
            if (domains.some(d => domain === d || domain.endsWith(`.${d}`))) {
              const mismatchKey = `${src} -> ${portal}`;
              sourceMismatches[mismatchKey] = (sourceMismatches[mismatchKey] || 0) + 1;
              matchedAny = true;
              break;
            }
          }
        }
      }
    }
  }

  console.log("--- JOBS BY SOURCE ---");
  for (const [src, count] of Object.entries(sourceCounts)) {
    console.log(`  - ${src}: ${count}`);
  }

  console.log("\n--- HOMEPAGE URLS REJECTED/DETECTED ---");
  for (const [src, count] of Object.entries(homepageCountPerSource)) {
    console.log(`  - ${src}: ${count} homepage URLs`);
  }

  console.log("\n--- MISSING URLS ---");
  for (const [src, count] of Object.entries(missingUrlCountPerSource)) {
    console.log(`  - ${src}: ${count} missing URLs`);
  }

  console.log("\n--- CAREERS -> PORTAL MISMATCHES ---");
  for (const [portal, count] of Object.entries(careersPortalMismatch)) {
    console.log(`  - careers -> ${portal}: ${count}`);
  }

  console.log("\n--- OTHER SOURCE MISMATCHES ---");
  for (const [mismatch, count] of Object.entries(sourceMismatches)) {
    console.log(`  - ${mismatch}: ${count}`);
  }

  console.log("\n=================================================");
  console.log("  DIAGNOSTIC COMPLETE                            ");
  console.log("=================================================");
}

runDiagnostic()
  .catch((err) => {
    console.error("Diagnostic error:", err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
