import { prisma } from "@/lib/prisma";
import { getResendClient, RESEND_FROM_EMAIL } from "./resend-client";
import {
  buildWelcomeEmail,
  buildJobAlertEmail,
  JobAlertItem,
} from "./email-templates";

// ─── Send Single Email ────────────────────────────────────────────────────────

async function sendEmail(
  to: string,
  subject: string,
  html: string
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const client = getResendClient();
  if (!client) {
    return { success: false, error: "Resend client not configured" };
  }

  try {
    const result = await client.emails.send({
      from: RESEND_FROM_EMAIL,
      to: [to],
      subject,
      html,
    });

    if (result.error) {
      console.error("[Resend] Email send error:", result.error);
      return { success: false, error: JSON.stringify(result.error) };
    }

    return { success: true, messageId: result.data?.id };
  } catch (err: any) {
    console.error("[Resend] Unexpected error:", err.message);
    return { success: false, error: err.message };
  }
}

// ─── Log Email ────────────────────────────────────────────────────────────────

async function logEmail(params: {
  userId: string;
  type: string;
  jobIds?: string[];
  status: string;
  providerMessageId?: string;
  errorMsg?: string;
}) {
  try {
    await prisma.emailLog.create({
      data: {
        userId: params.userId,
        type: params.type,
        jobIds: params.jobIds || [],
        status: params.status,
        providerMessageId: params.providerMessageId,
        errorMsg: params.errorMsg,
      },
    });
  } catch (err: any) {
    console.error("[EmailLog] Failed to log email:", err.message);
  }
}

// ─── Check Duplicate (Idempotency) ───────────────────────────────────────────

async function hasRecentEmailLog(
  userId: string,
  type: string,
  jobIds: string[],
  withinMinutes: number = 60
): Promise<boolean> {
  const cutoff = new Date(Date.now() - withinMinutes * 60 * 1000);

  const existing = await prisma.emailLog.findFirst({
    where: {
      userId,
      type,
      status: "sent",
      sentAt: { gte: cutoff },
      jobIds: { hasSome: jobIds },
    },
    select: { id: true },
  });

  return !!existing;
}

// ─── Send Welcome Email ───────────────────────────────────────────────────────

export async function sendWelcomeEmail(
  userId: string,
  userName: string,
  userEmail: string
): Promise<boolean> {
  // Idempotency: check if already sent
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { welcomeEmailSent: true },
  });

  if (user?.welcomeEmailSent) {
    console.log(`[Email] Welcome email already sent to user ${userId}. Skipping.`);
    return false;
  }

  const { subject, html } = buildWelcomeEmail(userName);
  const result = await sendEmail(userEmail, subject, html);

  if (result.success) {
    await prisma.user.update({
      where: { id: userId },
      data: {
        welcomeEmailSent: true,
        welcomeEmailSentAt: new Date(),
      },
    });

    await logEmail({
      userId,
      type: "welcome",
      status: "sent",
      providerMessageId: result.messageId,
    });

    console.log(`[Email] Welcome email sent to ${userEmail} (userId: ${userId})`);
    return true;
  } else {
    await logEmail({
      userId,
      type: "welcome",
      status: "failed",
      errorMsg: result.error,
    });

    console.error(`[Email] Failed to send welcome email to ${userEmail}: ${result.error}`);
    return false;
  }
}

// ─── Send Job Alert Email ─────────────────────────────────────────────────────

export async function sendJobAlertEmail(
  userId: string,
  userName: string,
  userEmail: string,
  jobs: JobAlertItem[]
): Promise<boolean> {
  if (jobs.length === 0) {
    console.log(`[Email] No relevant jobs for user ${userId}. Skipping email.`);
    return false;
  }

  // Idempotency: check for recent duplicate with same job set
  const jobIds = jobs.map((j) => j.id);
  const isDuplicate = await hasRecentEmailLog(userId, "job_alert", jobIds, 120);
  if (isDuplicate) {
    console.log(`[Email] Duplicate job alert detected for user ${userId}. Skipping.`);
    return false;
  }

  const { subject, html } = buildJobAlertEmail(userName, jobs);
  const result = await sendEmail(userEmail, subject, html);

  if (result.success) {
    await prisma.user.update({
      where: { id: userId },
      data: { lastJobEmailSentAt: new Date() },
    });

    await logEmail({
      userId,
      type: "job_alert",
      jobIds,
      status: "sent",
      providerMessageId: result.messageId,
    });

    console.log(
      `[Email] Job alert sent to ${userEmail} with ${jobs.length} jobs (userId: ${userId})`
    );
    return true;
  } else {
    await logEmail({
      userId,
      type: "job_alert",
      jobIds,
      status: "failed",
      errorMsg: result.error,
    });

    // Do NOT update lastJobEmailSentAt on failure — allow retry
    console.error(
      `[Email] Failed to send job alert to ${userEmail}: ${result.error}`
    );
    return false;
  }
}
