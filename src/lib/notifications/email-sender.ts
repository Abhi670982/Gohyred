import { prisma } from "@/lib/prisma";
import { getResendClient, RESEND_FROM_EMAIL } from "./resend-client";
import {
  buildWelcomeEmail,
  buildJobAlertEmail,
  buildEmailAddressChangedEmail,
  JobAlertItem,
} from "./email-templates";

// ─── Send Single Email ────────────────────────────────────────────────────────

async function sendEmail(
  to: string,
  subject: string,
  html: string
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  console.log(`[WELCOME DEBUG] sendEmail() → getResendClient()...`);
  const client = getResendClient();
  if (!client) {
    console.error("[WELCOME ERROR] Resend client is null — RESEND_API_KEY not configured.");
    return { success: false, error: "Resend client not configured" };
  }

  try {
    console.log(`[WELCOME DEBUG] Calling client.emails.send() to ${to} from ${RESEND_FROM_EMAIL}`);
    const result = await client.emails.send({
      from: RESEND_FROM_EMAIL,
      to: [to],
      subject,
      html,
    });

    if (result.error) {
      console.error("[WELCOME ERROR] Resend API returned error:", JSON.stringify(result.error));
      return { success: false, error: JSON.stringify(result.error) };
    }

    console.log(`[WELCOME DEBUG] Resend API success. Message ID: ${result.data?.id}`);
    return { success: true, messageId: result.data?.id };
  } catch (err: any) {
    console.error("[WELCOME ERROR] Resend API threw exception:", err.message);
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
  console.log(`[WELCOME DEBUG] sendWelcomeEmail() called for userId=${userId}, email=${userEmail}`);

  // Idempotency: check if already sent
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { welcomeEmailSent: true },
  });

  console.log(`[WELCOME DEBUG] welcomeEmailSent flag: ${user?.welcomeEmailSent ?? "USER_NOT_FOUND"}`);

  if (user?.welcomeEmailSent) {
    console.log(`[WELCOME DEBUG] Skipping — welcome email already sent to user ${userId}.`);
    return false;
  }

  if (!user) {
    console.error(`[WELCOME ERROR] User ${userId} not found in database. Cannot send welcome email.`);
    return false;
  }

  if (!userEmail || userEmail.trim() === "") {
    console.error(`[WELCOME ERROR] User ${userId} has empty email. Cannot send welcome email.`);
    return false;
  }

  console.log(`[WELCOME DEBUG] Building welcome email template...`);
  const { subject, html } = buildWelcomeEmail(userName);
  console.log(`[WELCOME DEBUG] Template built. Subject: "${subject}"`);

  console.log(`[WELCOME DEBUG] Calling sendEmail() → Resend API...`);
  const result = await sendEmail(userEmail, subject, html);
  console.log(`[WELCOME DEBUG] sendEmail() returned: success=${result.success}, messageId=${result.messageId || "none"}, error=${result.error || "none"}`);

  if (result.success) {
    console.log(`[WELCOME DEBUG] Updating welcomeEmailSent=true for user ${userId}...`);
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

    console.log(`[WELCOME DEBUG] Welcome email SENT successfully to ${userEmail} (userId: ${userId}, messageId: ${result.messageId})`);
    return true;
  } else {
    await logEmail({
      userId,
      type: "welcome",
      status: "failed",
      errorMsg: result.error,
    });

    console.error(`[WELCOME ERROR] Failed to send welcome email to ${userEmail}: ${result.error}`);
    return false;
  }
}

// ─── Email Address Changed (security notification to the OLD address) ─────────

/**
 * Sent after a verified email change commits. The recipient is the PREVIOUS
 * address, which is the whole point: the person who owned the account learns
 * about the change even if the new address belongs to an attacker.
 *
 * Best-effort: a notification failure must not fail the change itself (the
 * caller logs the error), but the outcome is recorded in the email log.
 */
export async function notifyEmailAddressChanged(params: {
  to: string;
  newEmail: string;
  fullName: string;
}): Promise<boolean> {
  const { subject, html } = buildEmailAddressChangedEmail({
    fullName: params.fullName,
    newEmail: params.newEmail,
    timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
  });
  const result = await sendEmail(params.to, subject, html);
  if (!result.success) {
    console.warn("[Email] Failed to send email-change notification:", result.error);
  }
  return result.success;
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
