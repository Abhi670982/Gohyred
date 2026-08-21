import { prisma } from "@/lib/prisma";
import { sendWelcomeEmail, sendJobAlertEmail } from "./email-sender";
import {
  findEligibleUsers,
  findRelevantNewJobs,
  NOTIFICATION_CONFIG,
  UserNotificationCandidate,
} from "./job-notifier";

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
 * Process a single user: fetch their profile, find relevant jobs, send email if applicable.
 */
async function processUser(
  user: UserNotificationCandidate,
  result: SchedulerResult
): Promise<void> {
  // Fetch full profile data for this user
  const profile = await prisma.profile.findUnique({
    where: { userId: user.userId },
    select: {
      skills: { select: { name: true } },
      location: true,
      experience: true,
      suggestedRoles: true,
      resumeCategory: true,
      resumeSummary: true,
      notificationJobMatches: true,
    },
  });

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
