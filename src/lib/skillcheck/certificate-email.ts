/**
 * certificate-email.ts — certificate notification email.
 * Reuses Gohyred's existing SMTP/nodemailer infrastructure. Called only from
 * the background certificate pipeline; idempotency is enforced by the caller
 * (email_status guard) — a retry never sends twice.
 */

import nodemailer from "nodemailer";
import { getGovServiceClient } from "@/lib/gov-supabase";

export interface CertificateEmailData {
  userId: string;
  number: string;
  candidateName: string;
  skillName: string;
  percentage: number;
  level: string;
  verificationToken: string;
}

const smtpHost = process.env.SMTP_HOST;
const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587;
const smtpUser = process.env.SMTP_USER;
const smtpPass = process.env.SMTP_PASS;
const smtpFrom = process.env.SMTP_FROM_EMAIL || "noreply@gohyred.ai";

let transporter: nodemailer.Transporter | null = null;
function getTransporter() {
  if (transporter) return transporter;
  if (!smtpHost || !smtpUser || !smtpPass) return null;
  transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });
  return transporter;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendCertificateEmail(d: CertificateEmailData): Promise<boolean> {
  // Resolve recipient: secondary profile mirror first, Clerk fallback.
  const sb = getGovServiceClient();
  const emailRow = await sb
    .from("gohyred_profiles")
    .select("email")
    .eq("user_id", d.userId)
    .maybeSingle();
  let to: string | null = (emailRow.data as any)?.email ?? null;

  if (!to) {
    try {
      const { currentUser } = await import("@clerk/nextjs/server");
      const user = await currentUser();
      to = user?.primaryEmailAddress?.emailAddress ?? null;
      // Opportunistic one-time sync into the secondary profile mirror.
      if (to) {
        await sb.from("gohyred_profiles").upsert({
          user_id: d.userId,
          full_name: [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "Candidate",
          email: to,
          avatar_url: user?.imageUrl ?? null,
        }, { onConflict: "user_id" });
      }
    } catch {
      to = null;
    }
  }
  if (!to) return false;

  const client = getTransporter();
  if (!client) {
    console.warn("[skillcheck] SMTP not configured; certificate email skipped");
    return false;
  }

  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "https://www.gohyred.com";
  const verifyUrl = `${siteUrl}/verify/${d.verificationToken}`;
  const certUrl = `${siteUrl}/skillcheck/certificates`;

  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;">
    <h2 style="margin:0 0 6px;color:#1d4ed8;">Your Gohyred SkillCheck Certificate is Ready</h2>
    <p style="margin:0 0 18px;color:#475569;">Congratulations, ${escapeHtml(d.candidateName)}!</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
      <tr><td style="padding:6px 0;color:#64748b;width:140px;">Skill</td><td style="font-weight:600;">${escapeHtml(d.skillName)}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b;">Score</td><td style="font-weight:600;">${Math.round(d.percentage)}%</td></tr>
      <tr><td style="padding:6px 0;color:#64748b;">Level</td><td style="font-weight:600;">${escapeHtml(d.level)}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b;">Certificate ID</td><td style="font-weight:600;">${escapeHtml(d.number)}</td></tr>
    </table>
    <p style="margin:0 0 22px;">
      <a href="${certUrl}" style="background:#1d4ed8;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:8px;font-weight:600;display:inline-block;">View Certificate</a>
      &nbsp;&nbsp;
      <a href="${verifyUrl}" style="color:#1d4ed8;text-decoration:underline;font-weight:600;">Public verification link</a>
    </p>
    <p style="margin:0;font-size:12px;color:#94a3b8;">
      Anyone can verify this certificate at ${escapeHtml(verifyUrl)}.
    </p>
  </div>`;

  try {
    const info = await client.sendMail({
      from: `Gohyred SkillCheck <${smtpFrom}>`,
      to,
      subject: `Your Gohyred SkillCheck Certificate is Ready — ${d.skillName} (${Math.round(d.percentage)}%)`,
      html,
    });
    console.log(`[skillcheck] certificate email sent: ${info.messageId}`);
    return true;
  } catch (err: any) {
    console.error("[skillcheck] certificate email failed:", err?.message ?? err);
    return false;
  }
}
