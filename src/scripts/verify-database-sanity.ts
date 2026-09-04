import * as dotenv from "dotenv";
dotenv.config();
dotenv.config({ path: ".env.local", override: true });

import { prisma } from "../lib/prisma";

async function runSanityCheck() {
  console.log("============================================================");
  console.log("=== DATABASE READ-ONLY SANITY AUDIT ===");
  console.log("============================================================\n");

  // 1. Total Job count
  const totalCount = await prisma.job.count();
  console.log(`1. Total Job Count in Database: ${totalCount} (Expected: 23,860)`);

  // 2. Employment distribution by type
  const typeGroups = await prisma.job.groupBy({
    by: ["type"],
    _count: { id: true },
  });
  console.log("\n2. Distribution by Job.type (Prisma enum):");
  console.table(typeGroups.map(g => ({ type: g.type, count: g._count.id })));

  // 3. Employment distribution by jobType
  const jobTypeGroups = await prisma.job.groupBy({
    by: ["jobType"],
    _count: { id: true },
  });
  console.log("\n3. Distribution by Job.jobType (String column):");
  console.table(jobTypeGroups.map(g => ({ jobType: g.jobType, count: g._count.id })));

  // 4. Null or Unexpected jobType values
  const nullJobTypes = await prisma.job.count({
    where: { jobType: null },
  });
  console.log(`\n4. Null jobType count: ${nullJobTypes} (Expected: 0)`);

  const allowedJobTypes = ["full-time", "part-time", "contract", "internship", "freelance", "temporary"];
  const unexpectedJobTypes = await prisma.job.count({
    where: { jobType: { notIn: allowedJobTypes } },
  });
  console.log(`5. Unexpected jobType values count: ${unexpectedJobTypes} (Expected: 0)`);

  // 5. Canonical Type vs JobType Consistency
  // Mapping check:
  // full_time -> full-time
  // part_time -> part-time
  // contract -> contract OR temporary
  // freelance -> freelance
  // internship -> internship
  const invalidTypeMappings = await prisma.job.count({
    where: {
      OR: [
        { type: "full_time", jobType: { not: "full-time" } },
        { type: "part_time", jobType: { not: "part-time" } },
        { type: "freelance", jobType: { not: "freelance" } },
        { type: "internship", jobType: { not: "internship" } },
        { type: "contract", jobType: { notIn: ["contract", "temporary"] } },
      ],
    },
  });
  console.log(`6. Invalid Type/JobType Mapping Inconsistencies: ${invalidTypeMappings} (Expected: 0)`);

  // 6. Check for non-intern collisions marked as internship
  // Substrings: internal, international, internet, interim, intermediate, interval, internist
  // Unless title contains a genuine internship token: \b(intern|interns|internship|internships|...)\b
  const collisionCandidates = await prisma.job.findMany({
    where: {
      type: "internship",
      OR: [
        { title: { contains: "internal", mode: "insensitive" } },
        { title: { contains: "international", mode: "insensitive" } },
        { title: { contains: "internet", mode: "insensitive" } },
        { title: { contains: "interim", mode: "insensitive" } },
        { title: { contains: "intermediate", mode: "insensitive" } },
        { title: { contains: "interval", mode: "insensitive" } },
      ],
    },
    select: { id: true, title: true, company: true, source: true, type: true, jobType: true },
  });

  const INTERN_REGEX = /\b(intern|interns|internship|internships|estagiario|stagiaire|praktikum|stajyer|tirocinio)\b/i;
  const falsePositiveCollisions = collisionCandidates.filter(j => !INTERN_REGEX.test(j.title));
  console.log(`\n7. Non-intern substring collisions currently marked as internship: ${falsePositiveCollisions.length} (Expected: 0)`);
  if (falsePositiveCollisions.length > 0) {
    console.log("   Collisions found:", falsePositiveCollisions);
  }

  // 7. Trainee-only records
  const traineeJobs = await prisma.job.findMany({
    where: {
      title: { contains: "trainee", mode: "insensitive" },
    },
    select: { id: true, title: true, company: true, source: true, type: true, jobType: true },
  });
  const nonInternshalaTrainees = traineeJobs.filter(j => j.source !== "internshala" && !INTERN_REGEX.test(j.title));
  const nonInternshalaTraineesMarkedIntern = nonInternshalaTrainees.filter(j => j.type === "internship");
  console.log(`\n8. Trainee records analyzed: ${traineeJobs.length}`);
  console.log(`   - Non-Internshala Trainees marked as internship: ${nonInternshalaTraineesMarkedIntern.length} (Expected: 0)`);

  // 8. Apprentice-only records
  const apprenticeJobs = await prisma.job.findMany({
    where: {
      title: { contains: "apprentice", mode: "insensitive" },
    },
    select: { id: true, title: true, company: true, source: true, type: true, jobType: true },
  });
  const apprenticeOnlyMarkedIntern = apprenticeJobs.filter(j => !INTERN_REGEX.test(j.title) && j.type === "internship");
  console.log(`\n9. Apprentice records analyzed: ${apprenticeJobs.length}`);
  console.log(`   - Apprentice-only records incorrectly marked as internship: ${apprenticeOnlyMarkedIntern.length} (Expected: 0)`);

  // 9. Co-op records
  const coopJobs = await prisma.job.findMany({
    where: {
      OR: [
        { title: { contains: "co-op", mode: "insensitive" } },
        { title: { contains: "coop", mode: "insensitive" } },
      ],
    },
    select: { id: true, title: true, company: true, source: true, type: true, jobType: true },
  });
  console.log(`\n10. Co-op records analyzed: ${coopJobs.length}`);

  console.log("\n============================================================");
  console.log("READ-ONLY SANITY AUDIT COMPLETE.");
  console.log("============================================================\n");
}

runSanityCheck()
  .catch(err => {
    console.error("Sanity check error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
