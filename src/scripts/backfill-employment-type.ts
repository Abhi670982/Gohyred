import * as dotenv from "dotenv";
dotenv.config();
dotenv.config({ path: ".env.local", override: true });

import * as fs from "fs";
import * as path from "path";
import { prisma } from "../lib/prisma";
import { JobType } from "@prisma/client";
import { classifyEmploymentType } from "../lib/utils/classifyEmploymentType";

interface UpdateItem {
  id: string;
  title: string;
  source: string;
  oldType: string;
  oldJobType: string | null;
  newPrismaType: JobType;
  newJobType: string;
  matchedBy: string;
}

function sanitizeDbUrl(rawUrl?: string): string {
  if (!rawUrl) return "[NOT SET]";
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.username ? parsed.username + "@" : ""}${parsed.host}${parsed.pathname}`;
  } catch {
    return "[MASKED]";
  }
}

async function main() {
  const isConfirmed = process.argv.includes("--confirm");

  console.log("============================================================");
  console.log("=== HISTORICAL EMPLOYMENT-TYPE BACKFILL SCRIPT ===");
  console.log("============================================================\n");

  const dbUrl = process.env.DATABASE_URL;
  console.log(`Database Target: ${sanitizeDbUrl(dbUrl)}`);
  console.log(`Execution Mode:  ${isConfirmed ? "⚡ LIVE EXECUTION (--confirm provided)" : "🛡️ DRY-RUN / PRE-FLIGHT (Use --confirm to execute)"}\n`);

  // 1. Load existing Job records
  console.log("1. Loading Job records from database...");
  const jobs = await prisma.job.findMany({
    select: {
      id: true,
      title: true,
      type: true,
      jobType: true,
      source: true,
      sourceProvider: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const total = jobs.length;
  console.log(`Loaded ${total} Job records.\n`);

  if (total === 0) {
    console.log("No jobs found in database. Exiting.");
    return;
  }

  // 2. Classify and determine diffs in memory
  console.log("2. Calculating canonical classifications...");
  const itemsToUpdate: UpdateItem[] = [];
  let unchangedCount = 0;
  let typeDiffCount = 0;
  let jobTypeDiffCount = 0;
  let fpInternshipCount = 0;
  let fnInternshipCount = 0;
  let conflictResolvedCount = 0;

  for (const job of jobs) {
    const curType = job.type;
    const curJobType = job.jobType;

    const classified = classifyEmploymentType({
      title: job.title,
      rawType: job.jobType,
      source: job.sourceProvider || job.source,
    });

    const newPrismaType = classified.prismaType as JobType;
    const newJobType = classified.prismaJobType;

    const isTypeDiff = curType !== newPrismaType;
    const isJobTypeDiff = (curJobType || "") !== newJobType;

    // Check if there was an internal conflict (e.g. type='internship' but jobType='fulltime')
    const curTypeNorm = curType.replace(/_/g, "-");
    const curJobTypeNorm = (curJobType || "").toLowerCase().replace(/_/g, "-");
    if (curJobTypeNorm && curTypeNorm !== curJobTypeNorm) {
      conflictResolvedCount++;
    }

    if (isTypeDiff || isJobTypeDiff) {
      if (isTypeDiff) typeDiffCount++;
      if (isJobTypeDiff) jobTypeDiffCount++;

      if (curType === "internship" && newPrismaType === "full_time") {
        fpInternshipCount++;
      }
      if (curType !== "internship" && newPrismaType === "internship") {
        fnInternshipCount++;
      }

      itemsToUpdate.push({
        id: job.id,
        title: job.title,
        source: job.source || "unknown",
        oldType: curType,
        oldJobType: curJobType,
        newPrismaType,
        newJobType,
        matchedBy: classified.matchedBy,
      });
    } else {
      unchangedCount++;
    }
  }

  // 3. Pre-Backfill Snapshot & Validation
  console.log("============================================================");
  console.log("=== PRE-BACKFILL SNAPSHOT SUMMARY ===");
  console.log("============================================================");
  console.log(`Total Records Analyzed:           ${total}`);
  console.log(`Unchanged Records:                ${unchangedCount} (${((unchangedCount / total) * 100).toFixed(2)}%)`);
  console.log(`Records To Update:                ${itemsToUpdate.length} (${((itemsToUpdate.length / total) * 100).toFixed(2)}%)`);
  console.log(`- type (Prisma enum) changes:     ${typeDiffCount}`);
  console.log(`- jobType (String column) changes:${jobTypeDiffCount}`);
  console.log(`- False-positive internships:     ${fpInternshipCount}`);
  console.log(`- Recovered internships:          ${fnInternshipCount}`);
  console.log(`- Historical conflicts resolved:  ${conflictResolvedCount}`);
  console.log("============================================================\n");

  // Safety threshold assertion: verify consistency with previous dry-run (23860 records, ~7841 diffs)
  if (Math.abs(total - 23860) > 100) {
    console.error(`⚠️ SAFETY HALT: Total record count (${total}) deviates from expected baseline (23,860).`);
    process.exit(1);
  }
  if (Math.abs(itemsToUpdate.length - 7841) > 100) {
    console.error(`⚠️ SAFETY HALT: Number of records to update (${itemsToUpdate.length}) deviates materially from dry-run expectation (7,841).`);
    process.exit(1);
  }

  // 4. Save Audit Log to disk
  const auditDir = path.join(process.cwd(), "src", "scripts", "audit-output");
  if (!fs.existsSync(auditDir)) {
    fs.mkdirSync(auditDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const auditFilePath = path.join(auditDir, `backfill-employment-type-${timestamp}.jsonl`);
  console.log(`3. Writing audit log to: ${auditFilePath}...`);

  const auditStream = fs.createWriteStream(auditFilePath, { encoding: "utf8" });
  for (const item of itemsToUpdate) {
    auditStream.write(JSON.stringify(item) + "\n");
  }
  auditStream.end();
  console.log(`✅ Audit log written (${itemsToUpdate.length} entries).\n`);

  // 5. If not confirmed, halt safely
  if (!isConfirmed) {
    console.log("============================================================");
    console.log("🛡️ DRY-RUN COMPLETED. NO DATABASE RECORDS WERE MODIFIED.");
    console.log("To execute the backfill against the database, run with --confirm:");
    console.log("npx tsx src/scripts/backfill-employment-type.ts --confirm");
    console.log("============================================================");
    return;
  }

  // 6. Execute Batched Backfill
  console.log("4. Executing batched database updates...");
  const BATCH_SIZE = 100;
  const totalBatches = Math.ceil(itemsToUpdate.length / BATCH_SIZE);
  const startTime = Date.now();
  let updatedCount = 0;

  for (let b = 0; b < totalBatches; b++) {
    const startIdx = b * BATCH_SIZE;
    const endIdx = Math.min(startIdx + BATCH_SIZE, itemsToUpdate.length);
    const batch = itemsToUpdate.slice(startIdx, endIdx);

    process.stdout.write(`Processing batch ${b + 1}/${totalBatches} (records ${startIdx + 1}–${endIdx} / ${itemsToUpdate.length})... `);

    try {
      await prisma.$transaction(
        batch.map((item) =>
          prisma.job.update({
            where: { id: item.id },
            data: {
              type: item.newPrismaType,
              jobType: item.newJobType,
            },
            select: { id: true },
          })
        ),
        { timeout: 60000, maxWait: 10000 }
      );
      updatedCount += batch.length;
      console.log(`[DONE]`);
    } catch (err: any) {
      console.error(`\n❌ ERROR in batch ${b + 1} (${startIdx + 1}–${endIdx}):`, err.message);
      console.error("Halting backfill to preserve integrity.");
      process.exit(1);
    }
  }

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\n============================================================`);
  console.log(`🎉 BACKFILL COMPLETED SUCCESSFULLY in ${durationSec}s!`);
  console.log(`Total records updated: ${updatedCount}`);
  console.log(`============================================================\n`);
}

main()
  .catch((err) => {
    console.error("Backfill execution failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
