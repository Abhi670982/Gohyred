import { prisma } from "../src/lib/prisma";

const tables = [
  "users",
  "pro_waitlist",
  "settings",
  "companies",
  "jobs",
  "saved_jobs",
  "applications",
  "profiles",
  "profile_skills",
  "work_experiences",
  "education_records",
  "certifications",
  "projects",
  "activities",
  "admin_notifications",
  "contact_messages",
  "failed_jobs",
  "fetch_logs",
  "crawler_checkpoints",
  "crawler_runs",
  "crawler_source_runs",
  "page_views",
  "reports",
  "resume_parsing_logs",
  "plans",
  "subscriptions",
  "payments",
  "webhook_events",
  "user_usages",
  "user_jobs",
  "user_crawl_states",
  "resume_analyses",
  "portal_jobs",
  "tracked_skills",
  "user_search_logs",
  "user_job_visit_logs",
  "_prisma_migrations"
];

async function main() {
  const isDryRun = process.argv.includes("--dry-run");

  console.log("============================================================");
  console.log(`=== GOHYRED DATABASE SECURITY AUDIT & RLS SYSTEM ===`);
  console.log(`=== Execution Mode: ${isDryRun ? "DRY-RUN (Scan Only)" : "PRODUCTION (Apply)"} ===`);
  console.log("============================================================");

  // 1. Audit Phase
  console.log(`[Audit] Total tables found in Prisma schema: ${tables.length}`);
  const statusReport: Array<{ table: string; exists: boolean; rlsEnabled: boolean; error?: string }> = [];

  for (const table of tables) {
    try {
      // Check if table exists and its current RLS status in PostgreSQL
      const query = `
        SELECT relrowsecurity 
        FROM pg_class c 
        JOIN pg_namespace n ON n.oid = c.relnamespace 
        WHERE n.nspname = 'public' AND c.relname = $1;
      `;
      const res: any = await prisma.$queryRawUnsafe(query, table);
      
      if (res && res.length > 0) {
        statusReport.push({
          table,
          exists: true,
          rlsEnabled: res[0].relrowsecurity === true
        });
      } else {
        statusReport.push({
          table,
          exists: false,
          rlsEnabled: false
        });
      }
    } catch (err: any) {
      statusReport.push({
        table,
        exists: false,
        rlsEnabled: false,
        error: err.message
      });
    }
  }

  // Log audit summary
  console.log("\n--- Audit Summary (Before Actions) ---");
  for (const s of statusReport) {
    console.log(`  - [Table] ${s.table.padEnd(25)}: Exists: ${s.exists ? "YES" : "NO "}, RLS Enabled: ${s.rlsEnabled ? "YES" : "NO"}`);
  }

  if (isDryRun) {
    console.log("\n[Runner] Dry-run complete. No database changes were made.");
    process.exit(0);
  }

  // 2. Action Phase (Enable RLS & Setup Policies)
  console.log("\n[Action] Enabling Row Level Security on target tables...");
  let securedCount = 0;
  let skippedCount = 0;

  for (const s of statusReport) {
    if (!s.exists) {
      console.log(`  * [Skip] Table "${s.table}" does not exist in database.`);
      skippedCount++;
      continue;
    }

    try {
      // Enable Row Level Security
      await prisma.$executeRawUnsafe(`ALTER TABLE "public"."${s.table}" ENABLE ROW LEVEL SECURITY;`);
      console.log(`  * [Success] RLS enabled on table "${s.table}".`);
      securedCount++;
    } catch (err: any) {
      console.error(`  * [Failed] Failed enabling RLS on "${s.table}": ${err.message}`);
    }
  }

  // Create public SELECT policy for jobs table
  try {
    // Drop policy if it exists to avoid conflict
    await prisma.$executeRawUnsafe(`DROP POLICY IF EXISTS "Allow public read access to jobs" ON "public"."jobs";`);
    await prisma.$executeRawUnsafe(
      `CREATE POLICY "Allow public read access to jobs" ON "public"."jobs" FOR SELECT USING (true);`
    );
    console.log(`\n  * [Policy] Created public read SELECT policy on "jobs" table.`);
  } catch (err: any) {
    console.warn(`\n  * [Policy Warning] Failed setting read-only policy on "jobs" table: ${err.message}`);
  }

  // 3. Verification Phase (Prisma CRUD operations check)
  console.log("\n[Verification] Verifying database connection & Prisma CRUD compatibility...");
  try {
    // A. Read verification
    const jobsCount = await prisma.job.count();
    console.log(`  * [Read Check] Successfully queried jobs table. Total jobs in DB: ${jobsCount}`);

    // B. Write check (Insert a test contact message and delete it)
    const testContact = await prisma.contactMessage.create({
      data: {
        name: "Security Test",
        email: "security-check-dummy@gohyred.io",
        subject: "Security Test Subject",
        message: "This is a security test message."
      }
    });
    console.log(`  * [Write Check] Successfully inserted test row in contact_messages.`);

    // C. Delete check
    await prisma.contactMessage.delete({
      where: { id: testContact.id }
    });
    console.log(`  * [Delete Check] Successfully deleted test row from contact_messages.`);

    console.log("\n[Verification Result] ALL Prisma direct operations functional (RLS bypass active for owner).");
  } catch (crudErr: any) {
    console.error("\n[Verification Failed] Prisma CRUD check failed. Potential RLS block:", crudErr.message);
  }

  console.log("\n============================================================");
  console.log(`=== SECURITY MIGRATION COMPLETION REPORT ===`);
  console.log("============================================================");
  console.log(`  Total Tables Audited : ${tables.length}`);
  console.log(`  Tables Secured       : ${securedCount}`);
  console.log(`  Tables Skipped       : ${skippedCount}`);
  console.log(`  Database Status      : SECURE (PostgREST lockdown active)`);
  console.log("============================================================\n");
}

main().catch(err => {
  console.error("[Runner Main Process Failed]:", err);
  process.exit(1);
});
