import { prisma } from "@/lib/prisma";
import { sendWelcomeEmail, sendJobAlertEmail } from "./email-sender";
import {
  findEligibleUsers,
  findRelevantNewJobs,
  NOTIFICATION_CONFIG,
  ELIGIBLE_USERS_BATCH_SIZE,
  UserNotificationCandidate,
} from "./job-notifier";

export interface AdminTriggerResult {
  totalEligible: number;
  processed: number;
  emailsSent: number;
  emailsSkippedNoJobs: number;
  emailsSkippedAlreadyNotified: number;
  emailsFailed: number;
  errors: string[];
}

// ─── Admin Execution Lock ────────────────────────────────────────────────────
// Lightweight in-memory lock to prevent double-trigger.
// Auto-expires after 5 minutes if execution crashes.
let adminJobAlertLock: { active: boolean; startedAt: number } | null = null;
const ADMIN_LOCK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

function acquireAdminLock(): boolean {
  // Check if existing lock has expired
  if (adminJobAlertLock && adminJobAlertLock.active) {
    const elapsed = Date.now() - adminJobAlertLock.startedAt;
    if (elapsed > ADMIN_LOCK_TIMEOUT_MS) {
      console.warn("[Admin Job Alert] Previous lock expired after timeout. Releasing.");
      adminJobAlertLock = null;
    } else {
      return false; // Lock is active and hasn't expired
    }
  }
  adminJobAlertLock = { active: true, startedAt: Date.now() };
  return true;
}

function releaseAdminLock(): void {
  adminJobAlertLock = null;
}

/**
 * Manually triggered job alert sender for admin dashboard.
 * 
 * Key differences from runNotificationScheduler:
 * 1. No 24-hour cooldown — admin explicitly wants to send now
 * 2. Uses lastJobEmailSentAt as checkpoint to avoid re-sending same jobs
 * 3. EmailLog deduplication still prevents duplicate emails
 * 4. Processes users in batches (same pattern as cron scheduler)
 */
export async function runAdminJobAlert(): Promise<AdminTriggerResult> {
  if (!acquireAdminLock()) {
    throw new Error("Job alert trigger is already running. Please wait for the current execution to complete.");
  }

  const startTime = Date.now();
  console.log("[ADMIN JOB ALERT] Trigger started");

  const result: AdminTriggerResult = {
    totalEligible: 0,
    processed: 0,
    emailsSent: 0,
    emailsSkippedNoJobs: 0,
    emailsSkippedAlreadyNotified: 0,
    emailsFailed: 0,
    errors: []
  };

  try {
    // Batch process users (same pattern as cron scheduler)
    let offset = 0;
    let batchNum = 0;

    while (true) {
      // Reuse existing findEligibleUsers but with relaxed timing
      // For admin trigger, we fetch users who have profiles with skills/location
      // and allow them even if lastJobEmailSentAt was recent
      const { users: batch, hasMore } = await findAdminEligibleUsers(offset);
      batchNum++;

      if (batch.length === 0 && !hasMore) break;

      result.totalEligible += batch.length;
      console.log(`[ADMIN JOB ALERT] Batch ${batchNum}: ${batch.length} users (offset: ${offset})`);

      for (const user of batch) {
        try {
          await processAdminUser(user, result);
          result.processed++;
        } catch (err: any) {
          const errorMsg = `User ${user.userId}: ${err.message}`;
          result.errors.push(errorMsg);
          console.error(`[ADMIN JOB ALERT] Error processing user:`, errorMsg);
          // Continue processing other users
        }
      }

      if (!hasMore) break;
      offset += batch.length;
    }

    const durationMs = Date.now() - startTime;
    console.log(
      `[ADMIN JOB ALERT] Completed in ${durationMs}ms. ` +
      `Sent: ${result.emailsSent}, Skipped (no jobs): ${result.emailsSkippedNoJobs}, ` +
      `Skipped (already notified): ${result.emailsSkippedAlreadyNotified}, ` +
      `Failed: ${result.emailsFailed}`
    );

    return result;
  } catch (err: any) {
    const errorMsg = `Admin trigger error: ${err.message}`;
    result.errors.push(errorMsg);
    console.error(`[ADMIN JOB ALERT] ${errorMsg}`);
    return result;
  } finally {
    releaseAdminLock();
  }
}

/**
 * Find users eligible for admin-triggered job alerts.
 * Relaxed compared to cron: no 24-hour cooldown enforced here.
 * Duplicate protection happens at EmailLog level in sendJobAlertEmail.
 */
async function findAdminEligibleUsers(
  offset: number
): Promise<{ users: UserNotificationCandidate[]; hasMore: boolean }> {
  const users = await prisma.user.findMany({
    where: {
      status: "active",
      email: { not: "" },
      welcomeEmailSent: true,
      profile: {
        isNot: null,
      },
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      lastJobEmailSentAt: true,
      createdAt: true,
      profile: {
        select: {
          notificationJobMatches: true,
          skills: { select: { name: true } },
          location: true,
          experience: true,
          suggestedRoles: true,
          resumeCategory: true,
          resumeSummary: true,
          department: true,
        },
      },
    },
    orderBy: [{ createdAt: "desc" }],
    skip: offset,
    take: ELIGIBLE_USERS_BATCH_SIZE + 1,
  });

  const hasMore = users.length > ELIGIBLE_USERS_BATCH_SIZE;
  const page = hasMore ? users.slice(0, ELIGIBLE_USERS_BATCH_SIZE) : users;

  // Filter: notification enabled + has personalization data
  // No 24-hour cooldown — admin explicitly triggered this
  const eligible = page.filter((user) => {
    const hasSkills = (user.profile?.skills?.length || 0) > 0;
    const hasLocation = (user.profile?.location || "").trim().length > 0;
    return hasSkills || hasLocation;
  });

  return {
    users: eligible.map((u) => ({
      userId: u.id,
      email: u.email,
      fullName: u.fullName,
      lastJobEmailSentAt: u.lastJobEmailSentAt,
      createdAt: u.createdAt,
      profile: u.profile
        ? {
            skills: u.profile.skills ?? [],
            location: u.profile.location,
            experience: u.profile.experience,
            suggestedRoles: u.profile.suggestedRoles ?? undefined,
            resumeCategory: u.profile.resumeCategory || undefined,
            resumeSummary: u.profile.resumeSummary || undefined,
            department: u.profile.department,
            notificationJobMatches: u.profile.notificationJobMatches ?? true,
          }
        : null,
    })),
    hasMore,
  };
}

/**
 * Process a single user for admin-triggered job alert.
 * Uses lastJobEmailSentAt as checkpoint to avoid re-sending already-sent jobs.
 * EmailLog deduplication in sendJobAlertEmail provides the actual duplicate protection.
 */
async function processAdminUser(
  user: UserNotificationCandidate,
  result: AdminTriggerResult
): Promise<void> {
  // Profile is already joined by findAdminEligibleUsers — no per-user re-query.
  const profile = user.profile;

  if (!profile) {
    console.log(`[ADMIN JOB ALERT] User ${user.userId} has no profile. Skipping.`);
    return;
  }

  // Checkpoint: use lastJobEmailSentAt to avoid re-sending jobs already sent
  const sinceDate =
    user.lastJobEmailSentAt || new Date(user.createdAt.getTime() - 24 * 60 * 60 * 1000);

  // Reuse existing findRelevantNewJobs (includes department + location + skill matching)
  const relevantJobs = await findRelevantNewJobs(user.userId, profile, sinceDate);

  if (relevantJobs.length === 0) {
    console.log(`[ADMIN JOB ALERT] User ${user.userId} (${user.fullName}) → no relevant jobs. Skipping.`);
    result.emailsSkippedNoJobs++;
    return;
  }

  // Reuse existing sendJobAlertEmail (includes EmailLog deduplication)
  const sent = await sendJobAlertEmail(
    user.userId,
    user.fullName,
    user.email,
    relevantJobs
  );

  if (sent) {
    result.emailsSent++;
    console.log(`[ADMIN JOB ALERT] User ${user.userId} → ${relevantJobs.length} jobs → email sent`);
  } else {
    // sendJobAlertEmail returns false for duplicates or failures
    // Check if it was a duplicate (EmailLog already has this set)
    const jobIds = relevantJobs.map((j) => j.id);
    const isDuplicate = await prisma.emailLog.findFirst({
      where: {
        userId: user.userId,
        type: "job_alert",
        status: "sent",
        jobIds: { hasSome: jobIds },
      },
      select: { id: true },
    });

    if (isDuplicate) {
      result.emailsSkippedAlreadyNotified++;
      console.log(`[ADMIN JOB ALERT] User ${user.userId} → already notified with overlapping jobs. Skipping.`);
    } else {
      result.emailsFailed++;
      console.error(`[ADMIN JOB ALERT] User ${user.userId} → email send failed`);
    }
  }
}

export interface SchedulerResult {
  totalEligible: number;
  processed: number;
  emailsSent: number;
  emailsSkippedNoJobs: number;
  emailsFailed: number;
  welcomeRetries: number;
  errors: string[];
}

/**
 * Welcome-email-only retry (called by cron).
 * Does NOT send job alerts — those are now admin-triggered only.
 */
export async function runWelcomeEmailRetries(): Promise<{ retries: number; errors: string[] }> {
  const result: { retries: number; errors: string[] } = { retries: 0, errors: [] };
  try {
    const schedulerResult: SchedulerResult = {
      totalEligible: 0, processed: 0, emailsSent: 0,
      emailsSkippedNoJobs: 0, emailsFailed: 0, welcomeRetries: 0, errors: [],
    };
    await retryFailedWelcomeEmails(schedulerResult);
    result.retries = schedulerResult.welcomeRetries;
    console.log(`[Cron] Welcome email retries: ${result.retries}`);
  } catch (err: any) {
    result.errors.push(err.message);
    console.error(`[Cron] Welcome email retry error:`, err.message);
  }
  return result;
}

/**
 * Main scheduler: processes all eligible users and sends personalized job alert emails.
 * Called by the cron endpoint hourly. Each user is evaluated independently based on
 * their own lastJobEmailSentAt timestamp.
 *
 * Architecture:
 * 1. Find all eligible users (batch query)
 * 2. For each user: find relevant new jobs since their last email
 * 3. If relevant jobs exist → send personalized email
 * 4. If no relevant jobs → skip (no email sent, no timestamp update)
 * 5. One user's failure does NOT stop processing for others
 */
export async function runNotificationScheduler(): Promise<SchedulerResult> {
  const startTime = Date.now();
  console.log("[Scheduler] Starting notification scheduler run...");

  const result: SchedulerResult = {
    totalEligible: 0,
    processed: 0,
    emailsSent: 0,
    emailsSkippedNoJobs: 0,
    emailsFailed: 0,
    welcomeRetries: 0,
    errors: []
  };

  try {
    // Step 1b: Retry failed welcome emails (fire-and-forget recovery)
    await retryFailedWelcomeEmails(result);

    // Step 2: Process eligible users in batches to avoid loading all into memory
    let offset = 0;
    let batchNum = 0;

    while (true) {
      const { users: batch, hasMore } = await findEligibleUsers(offset);
      batchNum++;

      if (batch.length === 0 && !hasMore) break;

      result.totalEligible += batch.length;
      console.log(
        `[Scheduler] Batch ${batchNum}: ${batch.length} eligible users (offset: ${offset}, hasMore: ${hasMore})`
      );

      for (const user of batch) {
        try {
          await processUser(user, result);
          result.processed++;
        } catch (err: any) {
          const errorMsg = `User ${user.userId}: ${err.message}`;
          result.errors.push(errorMsg);
          console.error(`[Scheduler] Error processing user:`, errorMsg);
          // Continue processing other users — don't let one failure stop all
        }
      }

      if (!hasMore) break;
      offset += batch.length;
    }

    const durationMs = Date.now() - startTime;
    console.log(
      `[Scheduler] Completed in ${durationMs}ms. ` +
        `Sent: ${result.emailsSent}, Skipped (no jobs): ${result.emailsSkippedNoJobs}, ` +
        `Failed: ${result.emailsFailed}, Welcome retries: ${result.welcomeRetries}`
    );

    return result;
  } catch (err: any) {
    const errorMsg = `Scheduler top-level error: ${err.message}`;
    result.errors.push(errorMsg);
    console.error(`[Scheduler] ${errorMsg}`);
    return result;
  }
}

/**
 * Retry welcome emails for users who signed up but whose welcome email failed.
 * A user is retry-eligible if:
 * - welcomeEmailSent is false
 * - Account is at least `welcomeRetryMinAgeMinutes` old (gives the initial fire-and-forget a chance)
 * - User has a valid email
 */
async function retryFailedWelcomeEmails(result: SchedulerResult): Promise<void> {
  const { welcomeRetryMinAgeMinutes } = NOTIFICATION_CONFIG;
  const retryCutoff = new Date(Date.now() - welcomeRetryMinAgeMinutes * 60 * 1000);

  const pendingUsers = await prisma.user.findMany({
    where: {
      status: "active",
      email: { not: "" },
      welcomeEmailSent: false,
      createdAt: { lte: retryCutoff },
    },
    select: {
      id: true,
      email: true,
      fullName: true,
    },
    take: 100, // Safety limit per run
  });

  for (const user of pendingUsers) {
    try {
      const sent = await sendWelcomeEmail(user.id, user.fullName, user.email);
      if (sent) result.welcomeRetries++;
    } catch (err: any) {
      console.error(`[Scheduler] Welcome email retry failed for ${user.email}:`, err.message);
    }
  }
}

/**
 * Process a single user: find relevant jobs using the profile ALREADY joined
 * by findEligibleUsers (no per-user profile re-query — N+1 removed), then
 * send the email if applicable.
 */
async function processUser(
  user: UserNotificationCandidate,
  result: SchedulerResult
): Promise<void> {
  // Profile was batch-fetched with the user; no extra query here.
  const profile = user.profile;

  if (!profile) {
    console.log(`[Scheduler] User ${user.userId} has no profile. Skipping.`);
    return;
  }

  // Determine the checkpoint: find jobs created after the user's last email
  const sinceDate =
    user.lastJobEmailSentAt || new Date(user.createdAt.getTime() - 24 * 60 * 60 * 1000);

  // Find relevant new jobs
  const relevantJobs = await findRelevantNewJobs(user.userId, profile, sinceDate);

  if (relevantJobs.length === 0) {
    console.log(
      `[Scheduler] No relevant new jobs for user ${user.userId} (${user.fullName}). Skipping.`
    );
    result.emailsSkippedNoJobs++;
    return;
  }

  // Send the job alert email
  const sent = await sendJobAlertEmail(
    user.userId,
    user.fullName,
    user.email,
    relevantJobs
  );

  if (sent) {
    result.emailsSent++;
  } else {
    result.emailsFailed++;
  }
}
