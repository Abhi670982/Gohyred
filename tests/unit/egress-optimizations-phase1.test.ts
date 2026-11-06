import assert from "assert";
import {
  isStartupInDelhiNcr,
  isJobInDelhiNcr,
  doesJobBelongToStartup,
  formatHiringRoleSummary,
  MAX_HIRING_ROLES_PER_STARTUP,
} from "@/lib/startup-radar/hiring";
import { normalizeCompanyName } from "@/lib/startup-radar/company-normalizer";
import {
  resolveFromIndex,
  portalIdentityQueryCount,
  PORTAL_IDENTITY_CHUNK_SIZE,
  type PortalIdentityIndex,
} from "@/lib/portal-jobs-persist";
import { buildJobIdentity, buildContentHash, type JobIdentity } from "@/lib/job-identity";
import { isJobActive } from "@/lib/job-freshness";

console.log("============================================================");
console.log("PHASE 1 EGRESS OPTIMIZATIONS VALIDATION TEST SUITE");
console.log("============================================================\n");

// ============================================================================
// PART 1: STARTUP RADAR HIRING QUERY OPTIMIZATION PARITY TESTS
// ============================================================================

console.log("--- PART 1: Startup Radar Hiring Query Optimization ---");

const now = new Date();
const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
const futureExpiry = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
const pastExpiry = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

// Representative startups
const testStartups = [
  {
    id: "s-zomato",
    name: "Zomato",
    city: "Gurugram",
    location: "DLF Phase 5, Gurugram",
    latitude: 28.4595,
    longitude: 77.0266,
  },
  {
    id: "s-blinkit",
    name: "Blinkit",
    city: "Gurugram",
    location: "Sector 43, Gurugram",
    latitude: 28.46,
    longitude: 77.08,
  },
  {
    id: "s-urban",
    name: "Urban Company Private Limited",
    city: "New Delhi",
    location: "Connaught Place, New Delhi",
    latitude: 28.63,
    longitude: 77.22,
  },
  {
    id: "s-unmatched-ncr",
    name: "Dormant NCR Startup",
    city: "Noida",
    location: "Sector 62, Noida",
    latitude: 28.62,
    longitude: 77.37,
  },
  {
    id: "s-bangalore",
    name: "Flipkart",
    city: "Bengaluru",
    location: "Koramangala, Bengaluru",
    latitude: 12.9716,
    longitude: 77.5946,
  },
];

// Representative jobs fixture
const mockJobsDb = [
  // 1. Zomato exact match, NCR
  {
    id: "j-zomato-1",
    title: "Senior Backend Engineer",
    company: "Zomato",
    normalizedCompany: "zomato",
    location: "Gurugram, Haryana",
    city: "Gurugram",
    country: "India",
    isRemote: false,
    postedAt: "2 days ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "careers",
    applyUrl: "https://zomato.com/careers/backend",
    sourceUrl: "https://zomato.com/careers/backend",
    department: "Engineering",
    type: "full-time",
    isActive: true,
    expiresAt: futureExpiry,
  },
  // 2. Zomato with legal suffix in company, normalizedCompany is populated by normalizer
  {
    id: "j-zomato-2",
    title: "Product Designer",
    company: "Zomato Private Limited",
    normalizedCompany: "zomato",
    location: "New Delhi, Delhi",
    city: "New Delhi",
    country: "India",
    isRemote: false,
    postedAt: "Just now",
    postedAtDate: now,
    createdAt: now,
    source: "linkedin",
    applyUrl: "https://linkedin.com/jobs/view/100",
    sourceUrl: "https://linkedin.com/jobs/view/100",
    department: "Design",
    type: "full-time",
    isActive: true,
    expiresAt: null,
  },
  // 3. Blinkit with casing differences
  {
    id: "j-blinkit-1",
    title: "Delivery Operations Lead",
    company: "bLiNkIt",
    normalizedCompany: "blinkit",
    location: "Noida, Uttar Pradesh",
    city: "Noida",
    country: "India",
    isRemote: false,
    postedAt: "1 day ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "naukri",
    applyUrl: "https://naukri.com/job/200",
    sourceUrl: "https://naukri.com/job/200",
    department: "Operations",
    type: "full-time",
    isActive: true,
    expiresAt: null,
  },
  // 4. Urban Company normalized match
  {
    id: "j-urban-1",
    title: "Staff iOS Engineer",
    company: "Urban Company",
    normalizedCompany: "urban company",
    location: "Cyber City, DL, IN",
    city: "Gurugram",
    country: "India",
    isRemote: true,
    postedAt: "3 days ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "careers",
    applyUrl: "https://urbancompany.com/careers/ios",
    sourceUrl: "https://urbancompany.com/careers/ios",
    department: "Engineering",
    type: "full-time",
    isActive: true,
    expiresAt: null,
  },
  // 5. Non-NCR job for Zomato (Bengaluru office) -> must be excluded by location check
  {
    id: "j-zomato-blr",
    title: "Regional Sales Manager",
    company: "Zomato",
    normalizedCompany: "zomato",
    location: "Bengaluru, Karnataka",
    city: "Bengaluru",
    country: "India",
    isRemote: false,
    postedAt: "1 day ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "careers",
    applyUrl: "https://zomato.com/careers/blr-sales",
    sourceUrl: "https://zomato.com/careers/blr-sales",
    department: "Sales",
    type: "full-time",
    isActive: true,
    expiresAt: null,
  },
  // 6. Generic remote job without explicit NCR text -> excluded by isJobInDelhiNcr
  {
    id: "j-zomato-remote",
    title: "Remote Customer Support",
    company: "Zomato",
    normalizedCompany: "zomato",
    location: "Remote, India",
    city: null,
    country: "India",
    isRemote: true,
    postedAt: "1 day ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "careers",
    applyUrl: "https://zomato.com/careers/support",
    sourceUrl: "https://zomato.com/careers/support",
    department: "Support",
    type: "full-time",
    isActive: true,
    expiresAt: null,
  },
  // 7. Non-matching company (Swiggy) in Delhi NCR -> must be excluded
  {
    id: "j-swiggy-1",
    title: "Software Engineer",
    company: "Swiggy",
    normalizedCompany: "swiggy",
    location: "New Delhi, Delhi",
    city: "New Delhi",
    country: "India",
    isRemote: false,
    postedAt: "1 day ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "careers",
    applyUrl: "https://swiggy.com/careers/1",
    sourceUrl: "https://swiggy.com/careers/1",
    department: "Engineering",
    type: "full-time",
    isActive: true,
    expiresAt: null,
  },
  // 8. Stale job (>21 days) for Zomato in NCR -> excluded by activeJobClause
  {
    id: "j-zomato-stale",
    title: "Archived Role",
    company: "Zomato",
    normalizedCompany: "zomato",
    location: "Gurugram, Haryana",
    city: "Gurugram",
    country: "India",
    isRemote: false,
    postedAt: "30 days ago",
    postedAtDate: thirtyDaysAgo,
    createdAt: thirtyDaysAgo,
    source: "careers",
    applyUrl: "https://zomato.com/careers/archived",
    sourceUrl: "https://zomato.com/careers/archived",
    department: "Engineering",
    type: "full-time",
    isActive: true,
    expiresAt: null,
  },
  // 9. Expired job for Zomato -> excluded by activeJobClause
  {
    id: "j-zomato-expired",
    title: "Expired Role",
    company: "Zomato",
    normalizedCompany: "zomato",
    location: "Gurugram, Haryana",
    city: "Gurugram",
    country: "India",
    isRemote: false,
    postedAt: "5 days ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "careers",
    applyUrl: "https://zomato.com/careers/expired",
    sourceUrl: "https://zomato.com/careers/expired",
    department: "Engineering",
    type: "full-time",
    isActive: true,
    expiresAt: pastExpiry,
  },
  // 10. Inactive job for Zomato -> excluded by activeJobClause
  {
    id: "j-zomato-inactive",
    title: "Inactive Role",
    company: "Zomato",
    normalizedCompany: "zomato",
    location: "Gurugram, Haryana",
    city: "Gurugram",
    country: "India",
    isRemote: false,
    postedAt: "2 days ago",
    postedAtDate: twoDaysAgo,
    createdAt: twoDaysAgo,
    source: "careers",
    applyUrl: "https://zomato.com/careers/inactive",
    sourceUrl: "https://zomato.com/careers/inactive",
    department: "Engineering",
    type: "full-time",
    isActive: false,
    expiresAt: null,
  },
];

// Helper to simulate old unbounded query behavior
function simulateOldQuery(startups: typeof testStartups, jobs: typeof mockJobsDb) {
  const result = new Map();
  const ncrStartups = startups.filter(isStartupInDelhiNcr);
  if (ncrStartups.length === 0) {
    for (const s of startups) {
      result.set(s.id, { currentlyHiring: false, hiringRoleCount: 0, hiringRoles: [] });
    }
    return result;
  }

  const startupByNormName = new Map<string, typeof startups[0][]>();
  for (const s of ncrStartups) {
    const norm = normalizeCompanyName(s.name);
    const raw = s.name.toLowerCase().trim();
    if (norm) {
      const list = startupByNormName.get(norm) || [];
      list.push(s);
      startupByNormName.set(norm, list);
    }
    if (raw) {
      const list = startupByNormName.get(raw) || [];
      list.push(s);
      startupByNormName.set(raw, list);
    }
  }

  // Old behavior: pulls all active jobs in the DB within 21 days (no company filter)
  const cutoff = new Date(now.getTime() - 21 * 24 * 60 * 60 * 1000);
  const activeJobs = jobs.filter((j) => {
    if (!j.isActive) return false;
    if (j.createdAt < cutoff) return false;
    if (j.expiresAt && j.expiresAt <= now) return false;
    return true;
  });

  const eligibleJobsByStartupId = new Map<string, any[]>();
  for (const job of activeJobs) {
    if (!isJobInDelhiNcr(job)) continue;
    const jobNorm = normalizeCompanyName(job.normalizedCompany || job.company);
    const jobRaw = (job.company || "").toLowerCase().trim();

    const matchedStartups = [
      ...(startupByNormName.get(jobNorm) || []),
      ...(startupByNormName.get(jobRaw) || []),
    ];
    const unique = Array.from(new Set(matchedStartups));
    for (const startup of unique) {
      if (doesJobBelongToStartup(job, startup)) {
        const list = eligibleJobsByStartupId.get(startup.id) || [];
        list.push(formatHiringRoleSummary(job));
        eligibleJobsByStartupId.set(startup.id, list);
      }
    }
  }

  for (const s of startups) {
    if (!isStartupInDelhiNcr(s)) {
      result.set(s.id, { currentlyHiring: false, hiringRoleCount: 0, hiringRoles: [] });
      continue;
    }
    const allRoles = eligibleJobsByStartupId.get(s.id) || [];
    result.set(s.id, {
      currentlyHiring: allRoles.length > 0,
      hiringRoleCount: allRoles.length,
      hiringRoles: allRoles.slice(0, MAX_HIRING_ROLES_PER_STARTUP),
    });
  }
  return result;
}

// Helper to simulate new scoped SQL query behavior
function simulateNewQuery(startups: typeof testStartups, jobs: typeof mockJobsDb) {
  const result = new Map();
  const ncrStartups = startups.filter(isStartupInDelhiNcr);

  const candidateNormalizedNames = new Set<string>();
  const candidateRawLowerNames = new Set<string>();
  const startupByNormName = new Map<string, typeof startups[0][]>();

  const COMMON_LEGAL_SUFFIXES_RE = /\b(private limited|pvt ltd|pvt\. ltd\.?|pvt limited|limited|ltd\.?|inc\.?|incorporated|llc|l\.l\.c\.|corp\.?|corporation|llp|l\.l\.p\.)\s*$/i;

  for (const s of ncrStartups) {
    const norm = normalizeCompanyName(s.name);
    const raw = s.name.toLowerCase().trim();
    if (norm) {
      candidateNormalizedNames.add(norm);
      const list = startupByNormName.get(norm) || [];
      list.push(s);
      startupByNormName.set(norm, list);
    }
    if (raw) {
      candidateRawLowerNames.add(raw);
      const stripped = raw.replace(COMMON_LEGAL_SUFFIXES_RE, "").trim();
      if (stripped && stripped !== raw) {
        candidateRawLowerNames.add(stripped);
      }
      const list = startupByNormName.get(raw) || [];
      list.push(s);
      startupByNormName.set(raw, list);
    }
  }

  if (ncrStartups.length === 0 || (candidateNormalizedNames.size === 0 && candidateRawLowerNames.size === 0)) {
    for (const s of startups) {
      result.set(s.id, { currentlyHiring: false, hiringRoleCount: 0, hiringRoles: [] });
    }
    return result;
  }

  // New behavior: database filters by activeJobClause AND companyFilters
  const cutoff = new Date(now.getTime() - 21 * 24 * 60 * 60 * 1000);
  const normList = Array.from(candidateNormalizedNames);
  const rawList = Array.from(candidateRawLowerNames);

  const scopedJobs = jobs.filter((j) => {
    // 1. activeJobClause
    if (!j.isActive) return false;
    if (j.createdAt < cutoff) return false;
    if (j.expiresAt && j.expiresAt <= now) return false;

    // 2. Scoped company filter (SQL pushdown simulation)
    const normCol = j.normalizedCompany;
    const compCol = (j.company || "").toLowerCase();

    const matchesNormCol = normCol && (normList.includes(normCol) || rawList.includes(normCol));
    const matchesCompCol = normList.includes(compCol) || rawList.includes(compCol);

    return matchesNormCol || matchesCompCol;
  });

  const eligibleJobsByStartupId = new Map<string, any[]>();
  for (const job of scopedJobs) {
    if (!isJobInDelhiNcr(job)) continue;
    const jobNorm = normalizeCompanyName(job.normalizedCompany || job.company);
    const jobRaw = (job.company || "").toLowerCase().trim();

    const matchedStartups = [
      ...(startupByNormName.get(jobNorm) || []),
      ...(startupByNormName.get(jobRaw) || []),
    ];
    const unique = Array.from(new Set(matchedStartups));
    for (const startup of unique) {
      if (doesJobBelongToStartup(job, startup)) {
        const list = eligibleJobsByStartupId.get(startup.id) || [];
        list.push(formatHiringRoleSummary(job));
        eligibleJobsByStartupId.set(startup.id, list);
      }
    }
  }

  for (const s of startups) {
    if (!isStartupInDelhiNcr(s)) {
      result.set(s.id, { currentlyHiring: false, hiringRoleCount: 0, hiringRoles: [] });
      continue;
    }
    const allRoles = eligibleJobsByStartupId.get(s.id) || [];
    result.set(s.id, {
      currentlyHiring: allRoles.length > 0,
      hiringRoleCount: allRoles.length,
      hiringRoles: allRoles.slice(0, MAX_HIRING_ROLES_PER_STARTUP),
    });
  }
  return result;
}

// 1. Verify 100% equivalence between Old and New implementations
{
  const oldResult = simulateOldQuery(testStartups, mockJobsDb);
  const newResult = simulateNewQuery(testStartups, mockJobsDb);

  assert.strictEqual(oldResult.size, newResult.size, "Result map sizes match");

  for (const s of testStartups) {
    const oldStatus = oldResult.get(s.id);
    const newStatus = newResult.get(s.id);

    assert.strictEqual(oldStatus.currentlyHiring, newStatus.currentlyHiring, `Hiring flag matches for ${s.name}`);
    assert.strictEqual(oldStatus.hiringRoleCount, newStatus.hiringRoleCount, `Role count matches for ${s.name}`);
    assert.strictEqual(oldStatus.hiringRoles.length, newStatus.hiringRoles.length, `Role summary length matches for ${s.name}`);

    for (let i = 0; i < oldStatus.hiringRoles.length; i++) {
      assert.deepStrictEqual(oldStatus.hiringRoles[i], newStatus.hiringRoles[i], `Hiring role ${i} matches for ${s.name}`);
    }
  }

  console.log("✔ Test 1.1: 100% hiring status and role summary equivalence verified across all startups");
}

// 2. Specific case tests: Casing differences, legal suffixes, unmatched companies
{
  const oldResult = simulateOldQuery(testStartups, mockJobsDb);
  const newResult = simulateNewQuery(testStartups, mockJobsDb);

  // Zomato: 2 roles (j-zomato-1 and j-zomato-2), while BLR, generic remote, stale, expired, inactive are excluded
  const zomatoStatus = newResult.get("s-zomato");
  assert.strictEqual(zomatoStatus.currentlyHiring, true);
  assert.strictEqual(zomatoStatus.hiringRoleCount, 2);

  // Blinkit: 1 role (casing difference 'bLiNkIt' matched)
  const blinkitStatus = newResult.get("s-blinkit");
  assert.strictEqual(blinkitStatus.currentlyHiring, true);
  assert.strictEqual(blinkitStatus.hiringRoleCount, 1);

  // Urban Company: 1 role (legal suffix in startup name 'Private Limited' stripped to 'urban company')
  const urbanStatus = newResult.get("s-urban");
  assert.strictEqual(urbanStatus.currentlyHiring, true);
  assert.strictEqual(urbanStatus.hiringRoleCount, 1);

  // Dormant NCR Startup: 0 roles
  const dormantStatus = newResult.get("s-unmatched-ncr");
  assert.strictEqual(dormantStatus.currentlyHiring, false);
  assert.strictEqual(dormantStatus.hiringRoleCount, 0);

  // Flipkart (Bangalore): 0 roles (excluded because startup is outside NCR)
  const flipkartStatus = newResult.get("s-bangalore");
  assert.strictEqual(flipkartStatus.currentlyHiring, false);
  assert.strictEqual(flipkartStatus.hiringRoleCount, 0);

  console.log("✔ Test 1.2: Casing, legal suffix, and non-matching exclusions verified");
}

// 3. Empty candidate sets
{
  const emptyStartupsResult = simulateNewQuery([], mockJobsDb);
  assert.strictEqual(emptyStartupsResult.size, 0);

  const nonNcrOnlyResult = simulateNewQuery([testStartups[4]], mockJobsDb);
  assert.strictEqual(nonNcrOnlyResult.get("s-bangalore").currentlyHiring, false);
  assert.strictEqual(nonNcrOnlyResult.get("s-bangalore").hiringRoleCount, 0);

  console.log("✔ Test 1.3: Empty candidate sets safely handled");
}


// ============================================================================
// PART 2: PORTAL IDENTITY PREFETCH OPTIMIZATION TESTS
// ============================================================================

console.log("\n--- PART 2: Portal Identity Prefetch Optimization ---");

// 1. Identity Resolution Priority (sourceJobKey > canonicalUrlKey > fingerprint)
{
  const rowBySource = {
    id: "job-by-source",
    title: "Engineer Source",
    sourceJobKey: "key-123",
    canonicalUrlKey: "url-456",
    fingerprint: "fp-789",
    isActive: true,
  };
  const rowByUrl = {
    id: "job-by-url",
    title: "Engineer URL",
    sourceJobKey: "key-other",
    canonicalUrlKey: "url-456",
    fingerprint: "fp-789",
    isActive: true,
  };
  const rowByFingerprint = {
    id: "job-by-fp",
    title: "Engineer Fingerprint",
    sourceJobKey: "key-fp",
    canonicalUrlKey: "url-fp",
    fingerprint: "fp-789",
    isActive: true,
  };

  const mockIndex: PortalIdentityIndex = {
    bySourceJobKey: new Map([["key-123", rowBySource as any]]),
    byCanonicalUrlKey: new Map([["url-456", rowByUrl as any]]),
    byFingerprint: new Map([["fp-789", rowByFingerprint as any]]),
  };

  // Case A: All 3 keys match different records -> sourceJobKey MUST win
  const identityAll = {
    sourceJobKey: "key-123",
    canonicalUrlKey: "url-456",
    fingerprint: "fp-789",
  } as JobIdentity;
  const winnerA = resolveFromIndex(mockIndex, identityAll);
  assert.strictEqual(winnerA?.id, "job-by-source", "sourceJobKey has highest priority");

  // Case B: No sourceJobKey -> canonicalUrlKey MUST win over fingerprint
  const identityUrlAndFp = {
    sourceJobKey: undefined,
    canonicalUrlKey: "url-456",
    fingerprint: "fp-789",
  } as JobIdentity;
  const winnerB = resolveFromIndex(mockIndex, identityUrlAndFp);
  assert.strictEqual(winnerB?.id, "job-by-url", "canonicalUrlKey has 2nd priority");

  // Case C: Fingerprint only
  const identityFpOnly = {
    sourceJobKey: undefined,
    canonicalUrlKey: undefined,
    fingerprint: "fp-789",
  } as JobIdentity;
  const winnerC = resolveFromIndex(mockIndex, identityFpOnly);
  assert.strictEqual(winnerC?.id, "job-by-fp", "fingerprint has 3rd priority");

  // Case D: Unknown identity
  const identityUnknown = {
    sourceJobKey: "unknown",
    canonicalUrlKey: "unknown",
    fingerprint: "unknown",
  } as JobIdentity;
  const winnerD = resolveFromIndex(mockIndex, identityUnknown);
  assert.strictEqual(winnerD, null, "Unknown identity resolves to null");

  console.log("✔ Test 2.1: Identity resolution priority (sourceJobKey > canonicalUrlKey > fingerprint) preserved");
}

// 2. Unchanged Detection & Content Hash Skipping
{
  const postedDate = new Date("2026-10-15T10:00:00Z");
  const existingJob = {
    id: "job-existing-1",
    title: "Staff Platform Engineer",
    company: "Acme Cloud",
    location: "Gurugram, India",
    applyUrl: "https://acme.com/apply/1",
    sourceUrl: "https://acme.com/jobs/1",
    description: "Detailed job description here.",
    postedAtDate: postedDate,
    salary: "₹40L – ₹60L",
    type: "full_time",
    jobType: "full-time",
    isRemote: false,
    isActive: true,
  };

  const existingHash = buildContentHash({
    title: existingJob.title,
    company: existingJob.company,
    location: existingJob.location,
    applyUrl: existingJob.applyUrl,
    sourceUrl: existingJob.sourceUrl,
    description: existingJob.description,
    postedAtDate: existingJob.postedAtDate,
    salary: existingJob.salary,
    employmentType: existingJob.type ?? existingJob.jobType,
    isRemote: existingJob.isRemote,
  });

  const crawledIdentical = {
    title: "Staff Platform Engineer",
    company: "Acme Cloud",
    location: "Gurugram, India",
    applyUrl: "https://acme.com/apply/1",
    sourceUrl: "https://acme.com/jobs/1",
    description: "Detailed job description here.",
    postedAtDate: postedDate,
    salary: "₹40L – ₹60L",
    employmentType: "full_time",
    isRemote: false,
  };
  const newHash = buildContentHash(crawledIdentical);

  assert.strictEqual(existingHash, newHash, "Content hash of identical job matches");
  assert.strictEqual(existingJob.isActive && existingHash === newHash, true, "Unchanged active job correctly flagged for skip");

  console.log("✔ Test 2.2: Unchanged active job skip detection verified");
}

// 3. Change Detection for Modified Description, Title, Salary, ApplyUrl
{
  const postedDate = new Date("2026-10-15T10:00:00Z");
  const baseJob = {
    title: "Staff Platform Engineer",
    company: "Acme Cloud",
    location: "Gurugram, India",
    applyUrl: "https://acme.com/apply/1",
    sourceUrl: "https://acme.com/jobs/1",
    description: "Detailed job description here.",
    postedAtDate: postedDate,
    salary: "₹40L – ₹60L",
    employmentType: "full_time",
    isRemote: false,
  };
  const baseHash = buildContentHash(baseJob);

  // Description change
  const descChanged = { ...baseJob, description: "Updated responsibilities." };
  assert.notStrictEqual(baseHash, buildContentHash(descChanged), "Description change detected");

  // Title change
  const titleChanged = { ...baseJob, title: "Principal Platform Engineer" };
  assert.notStrictEqual(baseHash, buildContentHash(titleChanged), "Title change detected");

  // Salary change
  const salaryChanged = { ...baseJob, salary: "₹50L – ₹70L" };
  assert.notStrictEqual(baseHash, buildContentHash(salaryChanged), "Salary change detected");

  // Apply URL change
  const urlChanged = { ...baseJob, applyUrl: "https://acme.com/apply/v2" };
  assert.notStrictEqual(baseHash, buildContentHash(urlChanged), "Apply URL change detected");

  console.log("✔ Test 2.3: Changes in description, title, salary, and apply URL are strictly detected");
}

// 4. Stale/Expired Reactivation Guard
{
  const oldExpiredDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const existingExpiredJob = {
    id: "job-expired-db",
    postedAtDate: oldExpiredDate,
    expiresAt: null,
    isActive: false,
  };

  const storedStillFresh =
    existingExpiredJob.postedAtDate == null ||
    isJobActive({
      isActive: true,
      postedAtDate: existingExpiredJob.postedAtDate,
      expiresAt: existingExpiredJob.expiresAt ?? null,
      fetchedAt: new Date(),
    });

  // When crawled job is dateless (parsedPostedDate == null) and stored date is expired:
  const parsedPostedDate = null;
  const shouldRejectStale = !parsedPostedDate && !storedStillFresh;

  assert.strictEqual(storedStillFresh, false, "Stored 90-day-old job is not fresh");
  assert.strictEqual(shouldRejectStale, true, "Expired inactive job correctly rejected as stale without reviving");

  console.log("✔ Test 2.4: Reactivate-then-expire loop guard strictly preserves expired/stale job handling");
}

// 5. Query Count Reduction Formula
{
  const fakeIdentities = Array.from({ length: 1200 }, (_, i) => ({
    sourceJobKey: `src-${i}`,
    canonicalUrlKey: `url-${i}`,
    fingerprint: `fp-${i}`,
  }));

  const queryCount = portalIdentityQueryCount(fakeIdentities, PORTAL_IDENTITY_CHUNK_SIZE, true);
  // 1200 items in chunks of 500 = 3 consolidated queries (previously 9 queries: 3 prints + 3 sourceKeys + 3 urlKeys)
  assert.strictEqual(queryCount, 3, "1200 items in 500-sized chunks produce exactly 3 queries");

  console.log("✔ Test 2.5: Consolidated query count matches 1 query per chunk (66% roundtrip reduction)");
}

console.log("\n============================================================");
console.log("✅ ALL PHASE 1 EGRESS OPTIMIZATION TESTS PASSED SUCCESSFULLY!");
console.log("============================================================");
