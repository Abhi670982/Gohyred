/* eslint-disable */
import * as dotenv from "dotenv";
dotenv.config();
dotenv.config({ path: ".env.local", override: true });

import { prisma } from '@/lib/prisma';
import { classifyEmploymentType, StandardEmploymentType } from '@/lib/utils/classifyEmploymentType';

interface JobRecord {
  id: string;
  title: string;
  type: string;
  jobType: string | null;
  source: string | null;
  sourceProvider: string | null;
  sourceUrl: string | null;
  applyUrl: string | null;
  company: string;
  isActive: boolean;
}

interface DiagnosticSample {
  id: string;
  title: string;
  company: string;
  source: string;
  currentType: string;
  currentJobType: string | null;
  proposedType: string;
  proposedPrismaType: string;
  matchedBy: string;
}

async function runDryRunAudit() {
  console.log("============================================================");
  console.log("=== DRY-RUN HISTORICAL EMPLOYMENT-TYPE AUDIT ===");
  console.log("============================================================\n");
  console.log("Reading existing Job records from database...");

  const jobs: JobRecord[] = await prisma.job.findMany({
    select: {
      id: true,
      title: true,
      type: true,
      jobType: true,
      source: true,
      sourceProvider: true,
      sourceUrl: true,
      applyUrl: true,
      company: true,
      isActive: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const total = jobs.length;
  console.log(`Fetched ${total} Job records.\n`);

  let unchangedCount = 0;
  let eitherChangedCount = 0;
  let typeChangedCount = 0;
  let jobTypeChangedCount = 0;
  let currentDisagreementCount = 0;

  // Transition matrices
  const typeTransitions: Record<string, Record<string, number>> = {};
  const jobTypeTransitions: Record<string, Record<string, number>> = {};

  // Source breakdowns
  const sourceStats: Record<string, {
    total: number;
    changed: number;
    fpInternship: number;
    fnInternship: number;
    disagreements: number;
  }> = {};

  // Diagnostic buckets
  const buckets = {
    internshipToFullTime: [] as DiagnosticSample[],
    fullTimeToInternship: [] as DiagnosticSample[],
    internshipToPartTime: [] as DiagnosticSample[],
    internshipToContract: [] as DiagnosticSample[],
    internshipToTemporary: [] as DiagnosticSample[],
    internshipToFreelance: [] as DiagnosticSample[],
    traineeRecords: [] as DiagnosticSample[],
    apprenticeRecords: [] as DiagnosticSample[],
    coopRecords: [] as DiagnosticSample[],
    collisionRecords: [] as DiagnosticSample[],
    multilingualSignals: [] as DiagnosticSample[],
    ambiguousRecords: [] as DiagnosticSample[],
    otherTransitions: [] as DiagnosticSample[],
  };

  const COLLISION_PATTERN = /\b(internal|international|internet|interim|intermediate|interval)\b/i;
  const MULTILINGUAL_PATTERN = /\b(estagi[aá]rio|estagio|estágio|practicante|pasant[ií]a|stagiaire|stage|stagiair|sch[uü]lerpraktikum|werkstudent|stajyer|stajyeri|tirocinio|tirocinante)\b/i;
  const TRAINEE_PATTERN = /\b(trainee|trainees|intern-trainee)\b/i;
  const APPRENTICE_PATTERN = /\b(apprentice|apprenticeship|apprenticeships)\b/i;
  const COOP_PATTERN = /\b(co-?op)\b/i;

  for (const job of jobs) {
    const curType = job.type;
    const curJobType = job.jobType;
    const sourceKey = (job.source || "unknown").toLowerCase();

    if (!sourceStats[sourceKey]) {
      sourceStats[sourceKey] = {
        total: 0,
        changed: 0,
        fpInternship: 0,
        fnInternship: 0,
        disagreements: 0,
      };
    }
    sourceStats[sourceKey].total++;

    // Check current disagreement between type and jobType
    // e.g. type = 'internship' but jobType = 'full-time', or type = 'full_time' but jobType = 'internship'
    const curTypeNormalized = curType.replace(/_/g, "-");
    const curJobTypeNormalized = (curJobType || "").toLowerCase().replace(/_/g, "-");
    const isCurrentDisagreement = curJobTypeNormalized && curTypeNormalized !== curJobTypeNormalized;
    if (isCurrentDisagreement) {
      currentDisagreementCount++;
      sourceStats[sourceKey].disagreements++;
    }

    // Run classification in memory
    const classified = classifyEmploymentType({
      title: job.title,
      rawType: job.jobType,
      source: job.sourceProvider || job.source,
    });

    const proposedPrismaType = classified.prismaType;
    const proposedJobType = classified.prismaJobType;
    const proposedStandard = classified.standardType;

    const isTypeChanged = curType !== proposedPrismaType;
    const isJobTypeChanged = (curJobType || "") !== proposedJobType;
    const isChanged = isTypeChanged || isJobTypeChanged;

    if (isChanged) {
      eitherChangedCount++;
      sourceStats[sourceKey].changed++;
    } else {
      unchangedCount++;
    }

    if (isTypeChanged) typeChangedCount++;
    if (isJobTypeChanged) jobTypeChangedCount++;

    // Record transitions
    if (!typeTransitions[curType]) typeTransitions[curType] = {};
    typeTransitions[curType][proposedPrismaType] = (typeTransitions[curType][proposedPrismaType] || 0) + 1;

    const jtKey = curJobType || "(null)";
    if (!jobTypeTransitions[jtKey]) jobTypeTransitions[jtKey] = {};
    jobTypeTransitions[jtKey][proposedJobType] = (jobTypeTransitions[jtKey][proposedJobType] || 0) + 1;

    const sample: DiagnosticSample = {
      id: job.id,
      title: job.title,
      company: job.company,
      source: job.source || "unknown",
      currentType: curType,
      currentJobType: curJobType,
      proposedType: proposedStandard,
      proposedPrismaType,
      matchedBy: classified.matchedBy,
    };

    // Classify into diagnostic buckets
    const lowerTitle = (job.title || "").toLowerCase();

    // 1. False Positive Internship: was internship, now full_time
    if (curType === "internship" && proposedPrismaType === "full_time") {
      buckets.internshipToFullTime.push(sample);
      sourceStats[sourceKey].fpInternship++;
    }

    // 2. False Negative Internship: was full_time/other, now internship
    if (curType !== "internship" && proposedPrismaType === "internship") {
      buckets.fullTimeToInternship.push(sample);
      sourceStats[sourceKey].fnInternship++;
    }

    // 3. Internship to other types
    if (curType === "internship" && proposedPrismaType === "part_time") {
      buckets.internshipToPartTime.push(sample);
    }
    if (curType === "internship" && proposedStandard === "contract") {
      buckets.internshipToContract.push(sample);
    }
    if (curType === "internship" && proposedStandard === "temporary") {
      buckets.internshipToTemporary.push(sample);
    }
    if (curType === "internship" && proposedPrismaType === "freelance") {
      buckets.internshipToFreelance.push(sample);
    }

    // 4. Trainee records
    if (TRAINEE_PATTERN.test(lowerTitle)) {
      buckets.traineeRecords.push(sample);
    }

    // 5. Apprentice records
    if (APPRENTICE_PATTERN.test(lowerTitle)) {
      buckets.apprenticeRecords.push(sample);
    }

    // 6. Co-op records
    if (COOP_PATTERN.test(lowerTitle)) {
      buckets.coopRecords.push(sample);
    }

    // 7. Collision keywords (internal, international, internet, etc.)
    if (COLLISION_PATTERN.test(lowerTitle)) {
      buckets.collisionRecords.push(sample);
    }

    // 8. Multilingual signals
    if (MULTILINGUAL_PATTERN.test(lowerTitle)) {
      buckets.multilingualSignals.push(sample);
    }

    // 9. Ambiguous records (e.g. matched purely by fallback when title has mixed cues)
    if (classified.matchedBy === "fallback_default" && isCurrentDisagreement) {
      buckets.ambiguousRecords.push(sample);
    }
  }

  // Print Summary Results
  console.log("============================================================");
  console.log("=== AGGREGATE RECLASSIFICATION SUMMARY ===");
  console.log("============================================================");
  console.log(`Total Records Analyzed:           ${total}`);
  console.log(`Total Records Unchanged:          ${unchangedCount} (${((unchangedCount / total) * 100).toFixed(2)}%)`);
  console.log(`Total Records That Would Change:  ${eitherChangedCount} (${((eitherChangedCount / total) * 100).toFixed(2)}%)`);
  console.log(`- type (Prisma enum) changed:     ${typeChangedCount}`);
  console.log(`- jobType (String) changed:       ${jobTypeChangedCount}`);
  console.log(`- Current type/jobType conflicts: ${currentDisagreementCount}`);
  console.log("");

  console.log("============================================================");
  console.log("=== TRANSITION MATRIX: Current type -> Proposed type ===");
  console.log("============================================================");
  console.table(typeTransitions);

  console.log("============================================================");
  console.log("=== TRANSITION MATRIX: Current jobType -> Proposed jobType ===");
  console.log("============================================================");
  console.table(jobTypeTransitions);

  console.log("============================================================");
  console.log("=== SOURCE-LEVEL BREAKDOWN ===");
  console.log("============================================================");
  console.table(sourceStats);

  console.log("============================================================");
  console.log("=== FOCUSED DIAGNOSTIC BUCKETS ===");
  console.log("============================================================");
  console.log(`1. Internship -> Full-Time (False Positives fixed):     ${buckets.internshipToFullTime.length}`);
  console.log(`2. Full-Time/Other -> Internship (Recovered Interns):   ${buckets.fullTimeToInternship.length}`);
  console.log(`3. Internship -> Part-Time:                             ${buckets.internshipToPartTime.length}`);
  console.log(`4. Internship -> Contract:                              ${buckets.internshipToContract.length}`);
  console.log(`5. Internship -> Temporary:                             ${buckets.internshipToTemporary.length}`);
  console.log(`6. Internship -> Freelance:                             ${buckets.internshipToFreelance.length}`);
  console.log(`7. Trainee-related records:                             ${buckets.traineeRecords.length}`);
  console.log(`8. Apprentice-related records:                          ${buckets.apprenticeRecords.length}`);
  console.log(`9. Co-op-related records:                               ${buckets.coopRecords.length}`);
  console.log(`10. Non-intern substring collisions (internal/etc.):    ${buckets.collisionRecords.length}`);
  console.log(`11. Multilingual signals:                               ${buckets.multilingualSignals.length}`);
  console.log(`12. Ambiguous conflict records:                         ${buckets.ambiguousRecords.length}`);
  console.log("");

  // Print Representative Samples
  function printSamples(name: string, list: DiagnosticSample[], max = 5) {
    console.log(`------------------------------------------------------------`);
    console.log(`Representative Samples for: ${name} (showing up to ${max} of ${list.length})`);
    console.log(`------------------------------------------------------------`);
    if (list.length === 0) {
      console.log("  (None found)");
      return;
    }
    list.slice(0, max).forEach((s, idx) => {
      console.log(`  [${idx + 1}] ID: ${s.id}`);
      console.log(`      Title: "${s.title}"`);
      console.log(`      Company: ${s.company} | Source: ${s.source}`);
      console.log(`      Current: type='${s.currentType}', jobType='${s.currentJobType}'`);
      console.log(`      Proposed: '${s.proposedType}' (prismaType='${s.proposedPrismaType}', matchedBy='${s.matchedBy}')`);
      console.log("");
    });
  }

  printSamples("1. False Positives (internship -> full-time)", buckets.internshipToFullTime, 6);
  printSamples("2. Recovered Internships (non-internship -> internship)", buckets.fullTimeToInternship, 6);
  printSamples("3. Trainee records", buckets.traineeRecords, 5);
  printSamples("4. Apprentice records", buckets.apprenticeRecords, 5);
  printSamples("5. Co-op records", buckets.coopRecords, 5);
  printSamples("6. Non-intern substring collisions", buckets.collisionRecords, 6);
  printSamples("7. Multilingual signals", buckets.multilingualSignals, 5);
  printSamples("8. Ambiguous conflict records", buckets.ambiguousRecords, 5);

  console.log("============================================================");
  console.log("NO DATABASE RECORDS WERE MODIFIED.");
  console.log("============================================================");
}

runDryRunAudit()
  .catch((err) => {
    console.error("Audit error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
