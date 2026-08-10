import fs from "fs";
import path from "path";
import { prisma } from "../lib/prisma";
import { JobSourceCategory, JobType, ExperienceLevel, LocationType, Prisma } from "@prisma/client";
import { normalizeEmploymentType } from "../lib/utils/normalizeEmploymentType";
import { normalizeExperienceLevel } from "../lib/utils/normalizeExperienceLevel";
import { determineRemoteType } from "../lib/utils/parseLocation";

/**
 * Phase 2: Execute Approved Company Career Database Backfill
 * 
 * SCOPE — STRICT:
 * - Company Career records ONLY (3,197 records target)
 * - Safe batched transaction mutation (with 30s timeout)
 * - Rollback snapshot export created before mutation
 * - Full post-backfill verification
 */
async function runExecution() {
  const isExecuteMode = process.argv.includes("--execute");

  console.log(`\n======================================================================`);
  console.log(`=== COMPANY CAREER CANONICAL DATABASE BACKFILL EXECUTION ===`);
  console.log(`======================================================================\n`);

  // 1. Target Condition: Strictly Company Career jobs ONLY
  const careersWhere: Prisma.JobWhereInput = {
    OR: [
      { sourceCategory: JobSourceCategory.COMPANY_CAREER },
      { source: "careers" },
      { source: "company_career" },
    ],
  };

  // Preflight Counts
  const totalCareersJobs = await prisma.job.count({ where: careersWhere });
  const totalPortalJobsInJobTable = await prisma.job.count({
    where: { sourceCategory: JobSourceCategory.JOB_PORTAL },
  });
  const totalDedicatedPortalJobs = await prisma.portalJob.count();

  console.log(`[1. PREFLIGHT ISOLATION CHECK]`);
  console.log(`  - Target Company Career Jobs:          ${totalCareersJobs}`);
  console.log(`  - Job Portal Jobs in Job table:        ${totalPortalJobsInJobTable} (SAFEGUARDED)`);
  console.log(`  - Job Portal Jobs in PortalJob table:  ${totalDedicatedPortalJobs} (SAFEGUARDED)`);
  console.log(`----------------------------------------------------------------------\n`);

  if (totalCareersJobs !== 3197) {
    throw new Error(`Preflight target count mismatch: expected 3197, got ${totalCareersJobs}`);
  }

  // Fetch all target jobs
  const jobs = await prisma.job.findMany({
    where: careersWhere,
    select: {
      id: true,
      title: true,
      company: true,
      location: true,
      locationType: true,
      isRemote: true,
      type: true,
      jobType: true,
      experience: true,
      experienceLevel: true,
      updatedAt: true,
    },
  });

  // Calculate canonical changes
  const toUpdate: Array<{
    id: string;
    original: {
      jobType: string | null;
      type: JobType;
      experienceLevel: ExperienceLevel;
      experience: string | null;
      isRemote: boolean;
      locationType: LocationType;
    };
    canonical: {
      jobType: string | null;
      type: JobType;
      experienceLevel: ExperienceLevel;
      experience: string | null;
      isRemote: boolean;
      locationType: LocationType;
    };
    changes: Record<string, { old: any; new: any }>;
  }> = [];

  const fieldUpdateCounts: Record<string, number> = {
    jobType: 0,
    type: 0,
    experienceLevel: 0,
    experience: 0,
    isRemote: 0,
    locationType: 0,
  };

  for (const job of jobs) {
    // Employment Type
    const rawTypeInput = job.jobType === "full_time"
      ? "full-time"
      : job.jobType === "part_time"
      ? "part-time"
      : (job.jobType || String(job.type || ""));

    const normType = normalizeEmploymentType(rawTypeInput, job.title);

    let canonicalJobTypeStr: string | null = job.jobType;
    let canonicalTypeEnum: JobType = job.type;

    if (normType) {
      canonicalJobTypeStr = normType;
      if (normType === "full-time") canonicalTypeEnum = JobType.full_time;
      else if (normType === "part-time") canonicalTypeEnum = JobType.part_time;
      else if (normType === "contract") canonicalTypeEnum = JobType.contract;
      else if (normType === "internship") canonicalTypeEnum = JobType.internship;
      else if (normType === "freelance") canonicalTypeEnum = JobType.freelance;
    }

    // Experience Level
    const normExp = normalizeExperienceLevel(job.experienceLevel, job.title) ||
                     normalizeExperienceLevel(job.experience, job.title);

    let canonicalExpEnum: ExperienceLevel = job.experienceLevel;
    let canonicalExpString: string | null = job.experience;

    if (normExp) {
      canonicalExpEnum = (normExp === "executive" ? ExperienceLevel.lead : normExp) as ExperienceLevel;
      canonicalExpString =
        normExp === "entry"
          ? "Entry Level"
          : normExp === "senior"
          ? "Senior (5+ yrs)"
          : normExp === "lead" || normExp === "executive"
          ? "Lead / Principal"
          : "Mid Level";
    }

    // Remote / Work Mode
    const normRemoteType = determineRemoteType(job.location || "");
    const canonicalIsRemote = normRemoteType === "remote" || (normRemoteType === "hybrid" ? false : job.isRemote);
    const canonicalLocType = (
      normRemoteType === "hybrid"
        ? LocationType.hybrid
        : canonicalIsRemote
        ? LocationType.remote
        : LocationType.onsite
    ) as LocationType;

    const changes: Record<string, { old: any; new: any }> = {};

    if (job.jobType !== canonicalJobTypeStr && canonicalJobTypeStr !== null) {
      changes.jobType = { old: job.jobType, new: canonicalJobTypeStr };
    }
    if (job.type !== canonicalTypeEnum) {
      changes.type = { old: job.type, new: canonicalTypeEnum };
    }
    if (job.experienceLevel !== canonicalExpEnum) {
      changes.experienceLevel = { old: job.experienceLevel, new: canonicalExpEnum };
    }
    if (job.experience !== canonicalExpString && canonicalExpString !== null) {
      changes.experience = { old: job.experience, new: canonicalExpString };
    }
    if (job.isRemote !== canonicalIsRemote) {
      changes.isRemote = { old: job.isRemote, new: canonicalIsRemote };
    }
    if (job.locationType !== canonicalLocType) {
      changes.locationType = { old: job.locationType, new: canonicalLocType };
    }

    if (Object.keys(changes).length > 0) {
      for (const field of Object.keys(changes)) {
        fieldUpdateCounts[field]++;
      }
      toUpdate.push({
        id: job.id,
        original: {
          jobType: job.jobType,
          type: job.type,
          experienceLevel: job.experienceLevel,
          experience: job.experience,
          isRemote: job.isRemote,
          locationType: job.locationType,
        },
        canonical: {
          jobType: canonicalJobTypeStr,
          type: canonicalTypeEnum,
          experienceLevel: canonicalExpEnum,
          experience: canonicalExpString,
          isRemote: canonicalIsRemote,
          locationType: canonicalLocType,
        },
        changes,
      });
    }
  }

  console.log(`[2. PREFLIGHT CHANGE CALCULATION]`);
  console.log(`  - Total Records Inspected:  ${jobs.length}`);
  console.log(`  - Records Requiring Update: ${toUpdate.length}`);
  console.log(`  - Records Already Canonical: ${jobs.length - toUpdate.length}`);
  console.log(`----------------------------------------------------------------------\n`);

  if (toUpdate.length !== 2071) {
    throw new Error(`Preflight update count mismatch: expected 2071, got ${toUpdate.length}`);
  }

  // --- BACKUP / SNAPSHOT CREATION ---
  const backupDir = path.join(process.cwd(), "scratch");
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const backupPath = path.join(backupDir, `company-careers-snapshot-${Date.now()}.json`);
  const snapshotData = jobs.map(j => ({
    id: j.id,
    company: j.company,
    title: j.title,
    location: j.location,
    jobType: j.jobType,
    type: j.type,
    experienceLevel: j.experienceLevel,
    experience: j.experience,
    isRemote: j.isRemote,
    locationType: j.locationType,
    updatedAt: j.updatedAt,
  }));

  fs.writeFileSync(backupPath, JSON.stringify(snapshotData, null, 2), "utf8");
  console.log(`[3. BACKUP & SNAPSHOT CREATION]`);
  console.log(`  - Snapshot File: ${backupPath}`);
  console.log(`  - Snapshot Records Saved: ${snapshotData.length}`);
  console.log(`----------------------------------------------------------------------\n`);

  if (!isExecuteMode) {
    console.log(`ℹ️ Preflight and Snapshot complete. To execute database mutation, pass --execute flag.`);
    return;
  }

  // --- BATCHED TRANSACTION MUTATION ---
  console.log(`[4. EXECUTING BATCHED MUTATION]`);
  const BATCH_SIZE = 50;
  let mutatedCount = 0;

  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const batch = toUpdate.slice(i, i + BATCH_SIZE);
    try {
      await prisma.$transaction(
        batch.map(item =>
          prisma.job.update({
            where: { id: item.id },
            data: {
              jobType: item.canonical.jobType,
              type: item.canonical.type,
              experienceLevel: item.canonical.experienceLevel,
              experience: item.canonical.experience,
              isRemote: item.canonical.isRemote,
              locationType: item.canonical.locationType,
            },
          })
        ),
        { timeout: 30000, maxWait: 10000 }
      );
      mutatedCount += batch.length;
      console.log(`  - Batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(toUpdate.length / BATCH_SIZE)} executed (${mutatedCount}/${toUpdate.length} records updated)`);
    } catch (err: any) {
      console.error(`❌ Batch update failed at offset ${i}:`, err.message);
      throw err;
    }
  }

  console.log(`\n✅ DATABASE MUTATION COMPLETED SUCCESSFULLY! Updated ${mutatedCount} records in PostgreSQL.`);
  console.log(`----------------------------------------------------------------------\n`);

  // --- POST-BACKFILL VERIFICATION ---
  console.log(`[5. POST-BACKFILL VERIFICATION]`);
  const postJobs = await prisma.job.findMany({
    where: careersWhere,
    select: {
      id: true,
      title: true,
      location: true,
      locationType: true,
      isRemote: true,
      type: true,
      jobType: true,
      experience: true,
      experienceLevel: true,
    },
  });

  let remainingMismatches = 0;
  for (const job of postJobs) {
    const rawTypeInput = job.jobType === "full_time"
      ? "full-time"
      : job.jobType === "part_time"
      ? "part-time"
      : (job.jobType || String(job.type || ""));

    const normType = normalizeEmploymentType(rawTypeInput, job.title);

    let canonicalJobTypeStr: string | null = job.jobType;
    let canonicalTypeEnum: JobType = job.type;
    if (normType) {
      canonicalJobTypeStr = normType;
      if (normType === "full-time") canonicalTypeEnum = JobType.full_time;
      else if (normType === "part-time") canonicalTypeEnum = JobType.part_time;
      else if (normType === "contract") canonicalTypeEnum = JobType.contract;
      else if (normType === "internship") canonicalTypeEnum = JobType.internship;
      else if (normType === "freelance") canonicalTypeEnum = JobType.freelance;
    }

    const normExp = normalizeExperienceLevel(job.experienceLevel, job.title) ||
                     normalizeExperienceLevel(job.experience, job.title);

    let canonicalExpEnum: ExperienceLevel = job.experienceLevel;
    let canonicalExpString: string | null = job.experience;
    if (normExp) {
      canonicalExpEnum = (normExp === "executive" ? ExperienceLevel.lead : normExp) as ExperienceLevel;
      canonicalExpString =
        normExp === "entry"
          ? "Entry Level"
          : normExp === "senior"
          ? "Senior (5+ yrs)"
          : normExp === "lead" || normExp === "executive"
          ? "Lead / Principal"
          : "Mid Level";
    }

    const normRemoteType = determineRemoteType(job.location || "");
    const canonicalIsRemote = normRemoteType === "remote" || (normRemoteType === "hybrid" ? false : job.isRemote);
    const canonicalLocType = (
      normRemoteType === "hybrid"
        ? LocationType.hybrid
        : canonicalIsRemote
        ? LocationType.remote
        : LocationType.onsite
    ) as LocationType;

    if (
      job.jobType !== canonicalJobTypeStr ||
      job.type !== canonicalTypeEnum ||
      job.experienceLevel !== canonicalExpEnum ||
      job.experience !== canonicalExpString ||
      job.isRemote !== canonicalIsRemote ||
      job.locationType !== canonicalLocType
    ) {
      remainingMismatches++;
    }
  }

  const postPortalJobsInJobTable = await prisma.job.count({
    where: { sourceCategory: JobSourceCategory.JOB_PORTAL },
  });
  const postDedicatedPortalJobs = await prisma.portalJob.count();

  console.log(`  - Total Company Career Records Inspected: ${postJobs.length}`);
  console.log(`  - Remaining Canonical Mismatches:          ${remainingMismatches} (Expected: 0)`);
  console.log(`  - Job Portal Jobs in Job table:           ${postPortalJobsInJobTable} (UNTOUCHED)`);
  console.log(`  - Dedicated PortalJob records:             ${postDedicatedPortalJobs} (UNTOUCHED)`);
  console.log(`----------------------------------------------------------------------\n`);

  if (remainingMismatches !== 0) {
    throw new Error(`Post-backfill verification failed: ${remainingMismatches} mismatches remain.`);
  }

  console.log(`======================================================================`);
  console.log(`=== POST-BACKFILL VERIFICATION SUCCESSFUL: 100% CANONICAL DATABASE ===`);
  console.log(`======================================================================\n`);
}

runExecution()
  .catch(err => {
    console.error("Backfill execution error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
