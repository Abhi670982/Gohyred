/**
 * team-application-email.ts
 *
 * Resend notifications for the public "Join Our Team" flow:
 *  1. Admin/recruitment notification — full candidate details + resume link.
 *  2. Applicant confirmation — professional acknowledgement.
 *
 * Emails are always fired AFTER the application is persisted. Failures are
 * logged server-side (message only — never API keys or candidate PII beyond
 * what is already stored) and never propagated to the caller's success path.
 */

import { prisma } from "@/lib/prisma";
import { buildResumeAccessUrl } from "@/lib/team-application-resume";
import { getResendClient, RESEND_FROM_EMAIL, SITE_URL } from "./resend-client";

const DEFAULT_RECRUITMENT_EMAIL = "akchauhan1172@gmail.com";

export interface TeamApplicationRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  college: string;
  course: string;
  graduationYear: number;
  location: string | null;
  linkedinUrl: string | null;
  githubUrl: string | null;
  portfolioUrl: string | null;
  experience: string | null;
  introduction: string | null;
  resumeUrl: string | null;
  resumeFileName: string | null;
  createdAt: Date;
}

function escapeHtml(text: string): string {
  if (!text) return "";
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Resolve the configured Gohyred recruitment/admin inbox.
 * Priority: RECRUITMENT_EMAIL env → Settings.contactEmail → hardcoded default.
 */
export async function getRecruitmentEmail(): Promise<string> {
  const envEmail = process.env.RECRUITMENT_EMAIL?.trim();
  if (envEmail) return envEmail;
  try {
    const settings = await prisma.settings.findUnique({
      where: { settingsId: "global" },
      select: { contactEmail: true },
    });
    if (settings?.contactEmail?.trim()) return settings.contactEmail.trim();
  } catch (error) {
    console.error("[Team Application] Failed to resolve recruitment email from settings:", error);
  }
  return DEFAULT_RECRUITMENT_EMAIL;
}

function linkCell(href: string | null | undefined, label: string): string {
  if (!href) return "<span style=\"color:#9ca3af;\">—</span>";
  return `<a href="${escapeHtml(href)}" style="color:#4f46e5;text-decoration:none;">${escapeHtml(label)}</a>`;
}

function detailRow(label: string, value: string): string {
  return `<tr>
    <td style="padding:8px 12px;font-weight:600;color:#374151;width:180px;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:8px 12px;color:#4b5563;vertical-align:top;text-align:left;">${value}</td>
  </tr>`;
}

function buildRecruitmentEmail(app: TeamApplicationRecord): { subject: string; html: string } {
  const resumeHref = app.resumeUrl ? buildResumeAccessUrl(app.id, SITE_URL) : null;
  const resumeCell = resumeHref
    ? `<a href="${resumeHref}" style="color:#4f46e5;text-decoration:none;">View / download resume (link expires in 7 days)</a>`
    : "<span style=\"color:#9ca3af;\">No resume uploaded</span>";

  const intro = app.introduction
    ? `<p style="margin:0 0 20px;font-size:14px;color:#4b5563;line-height:1.6;">${escapeHtml(app.introduction)}</p>`
    : "";

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
      <h2 style="color:#1e293b;margin:0 0 8px;font-size:22px;font-weight:700;">New Join Our Team application</h2>
      <p style="margin:0 0 20px;font-size:13px;color:#6b7280;">Submitted ${app.createdAt.toLocaleString("en-IN", { timeZone: process.env.TZ || "Asia/Kolkata" })}</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
        ${detailRow("Name", escapeHtml(app.fullName))}
        ${detailRow("Email", `<a href="mailto:${escapeHtml(app.email)}" style="color:#4f46e5;">${escapeHtml(app.email)}</a>`)}
        ${detailRow("Phone", escapeHtml(app.phone))}
        ${detailRow("Role", escapeHtml(app.role))}
        ${detailRow("College / University", escapeHtml(app.college))}
        ${detailRow("Course / Degree", escapeHtml(app.course))}
        ${detailRow("Graduation Year", String(app.graduationYear))}
        ${detailRow("Location", escapeHtml(app.location || "—"))}
        ${detailRow("LinkedIn", linkCell(app.linkedinUrl, app.linkedinUrl || ""))}
        ${detailRow("GitHub", linkCell(app.githubUrl, app.githubUrl || ""))}
        ${detailRow("Portfolio", linkCell(app.portfolioUrl, app.portfolioUrl || ""))}
        ${detailRow("Experience", escapeHtml(app.experience || "—"))}
        ${detailRow("Resume", resumeCell)}
      </table>
      ${intro}
      <hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0;" />
      <p style="font-size:12px;color:#9ca3af;text-align:center;">Application ID: ${app.id} · Manage in the <a href="${SITE_URL}/admin-console/team-applications" style="color:#4f46e5;">admin dashboard</a></p>
    </div>
  `;

  return {
    subject: `New Join Our Team application — ${app.fullName} (${app.role})`,
    html,
  };
}

function buildConfirmationEmail(app: TeamApplicationRecord): { subject: string; html: string } {
  const content = `
    <h1 style="margin:0 0 16px;font-size:24px;font-weight:700;color:#1e293b;">Thank you for applying</h1>
    <p style="margin:0 0 12px;font-size:16px;color:#475569;line-height:1.6;">Hi ${escapeHtml(app.fullName.split(" ")[0] || "there")},</p>
    <p style="margin:0 0 12px;font-size:16px;color:#475569;line-height:1.6;">
      Thanks for your interest in joining Gohyred. We've received your application for
      <strong style="color:#1e293b;">${escapeHtml(app.role)}</strong>.
    </p>
    <p style="margin:0 0 28px;font-size:16px;color:#475569;line-height:1.6;">
      Our team reviews every application carefully. If your profile looks like a fit, we'll reach out
      to schedule a conversation. Until then, you can explore current opportunities on our
      <a href="${SITE_URL}/jobs" style="color:#4f46e5;text-decoration:none;">job board</a>.
    </p>
  `;
  const wrapper = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Gohyred</title></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
        <tr><td style="padding:28px 32px 20px;border-bottom:1px solid #e5e7eb;">
          <span style="font-size:24px;font-weight:800;color:#000000;letter-spacing:-0.5px;">Gohyred</span>
        </td></tr>
        <tr><td style="padding:32px;">${content}</td></tr>
        <tr><td style="padding:20px 32px 28px;border-top:1px solid #e5e7eb;">
          <p style="margin:0 0 8px;font-size:12px;color:#9ca3af;text-align:center;">
            You're receiving this because you submitted an application at <a href="${SITE_URL}" style="color:#000000;text-decoration:none;">gohyred.com</a>.
          </p>
          <p style="margin:0;font-size:11px;color:#9ca3af;text-align:center;">&copy; ${new Date().getFullYear()} Gohyred. All rights reserved.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject: `Application received — Join Our Team @ Gohyred`, html: wrapper };
}

async function sendResendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const client = getResendClient();
  if (!client) {
    console.error("[Team Application Email] Resend client not configured — email skipped.");
    return false;
  }
  try {
    const result = await client.emails.send({ from: RESEND_FROM_EMAIL, to: [to], subject, html });
    if (result.error) {
      console.error("[Team Application Email] Resend API error:", result.error);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[Team Application Email] Resend send threw:", error);
    return false;
  }
}

/**
 * Send both notifications. Never throws — callers must treat this as
 * best-effort secondary work that must not affect the persisted application.
 */
export async function sendTeamApplicationEmails(app: TeamApplicationRecord): Promise<void> {
  try {
    const recruitmentEmail = await getRecruitmentEmail();
    const results = await Promise.allSettled([
      (async () => {
        const { subject, html } = buildRecruitmentEmail(app);
        const ok = await sendResendEmail(recruitmentEmail, subject, html);
        if (!ok) console.error("[Team Application Email] Admin notification failed for application", app.id);
      })(),
      (async () => {
        const { subject, html } = buildConfirmationEmail(app);
        const ok = await sendResendEmail(app.email, subject, html);
        if (!ok) console.error("[Team Application Email] Confirmation email failed for applicant", app.id);
      })(),
    ]);
    results.forEach((r, i) => {
      if (r.status === "rejected") {
        console.error(`[Team Application Email] Email task ${i} rejected:`, r.reason);
      }
    });
  } catch (error) {
    // Outer safety net — email work must never interfere with the submission.
    console.error("[Team Application Email] Notification dispatch failed:", error);
  }
}