import { SITE_URL } from "./resend-client";

function escapeHtml(text: string): string {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Base email wrapper with GoHyred branding.
 */
function baseLayout(content: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GoHyred</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
          <!-- Logo Header -->
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #e5e7eb;">
              <table cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td>
                    <span style="font-size:24px;font-weight:800;color:#6366f1;letter-spacing:-0.5px;">Go</span><span style="font-size:24px;font-weight:800;color:#1e293b;letter-spacing:-0.5px;">Hyred</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Content -->
          <tr>
            <td style="padding:32px;">
              ${content}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding:20px 32px 28px;border-top:1px solid #e5e7eb;">
              <p style="margin:0 0 8px;font-size:12px;color:#9ca3af;text-align:center;">
                You're receiving this because you signed up at <a href="${SITE_URL}" style="color:#6366f1;text-decoration:none;">gohyred.com</a>.
              </p>
              <p style="margin:0;font-size:11px;color:#9ca3af;text-align:center;">
                &copy; ${new Date().getFullYear()} GoHyred. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ─── Welcome Email ────────────────────────────────────────────────────────────

export function buildWelcomeEmail(userName: string): { subject: string; html: string } {
  const safeName = escapeHtml(userName || "there");

  const content = `
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:700;color:#1e293b;">Welcome to GoHyred 🚀</h1>
    <p style="margin:0 0 12px;font-size:16px;color:#475569;line-height:1.6;">
      Hey ${safeName},
    </p>
    <p style="margin:0 0 20px;font-size:16px;color:#475569;line-height:1.6;">
      We're excited to have you on board! GoHyred is your AI-powered career companion that helps you discover the best job opportunities tailored to your skills and preferences.
    </p>
    <p style="margin:0 0 28px;font-size:15px;color:#64748b;line-height:1.6;">
      Here's what you can do next:
    </p>
    <table cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:28px;">
      <tr>
        <td style="padding:10px 16px;background:#f8fafc;border-radius:10px;margin-bottom:8px;">
          <p style="margin:0;font-size:14px;color:#475569;"><strong style="color:#6366f1;">✦</strong> Upload your resume for AI-powered skill matching</p>
        </td>
      </tr>
      <tr><td style="height:8px;"></td></tr>
      <tr>
        <td style="padding:10px 16px;background:#f8fafc;border-radius:10px;">
          <p style="margin:0;font-size:14px;color:#475569;"><strong style="color:#6366f1;">✦</strong> Explore curated jobs from top platforms</p>
        </td>
      </tr>
      <tr><td style="height:8px;"></td></tr>
      <tr>
        <td style="padding:10px 16px;background:#f8fafc;border-radius:10px;">
          <p style="margin:0;font-size:14px;color:#475569;"><strong style="color:#6366f1;">✦</strong> Get personalized job alerts in your inbox</p>
        </td>
      </tr>
    </table>
    <table cellpadding="0" cellspacing="0" width="100%">
      <tr>
        <td align="center">
          <a href="${SITE_URL}/jobs" style="display:inline-block;padding:14px 36px;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;border-radius:12px;box-shadow:0 4px 12px rgba(99,102,241,0.3);">
            Explore Jobs →
          </a>
        </td>
      </tr>
    </table>
  `;

  return {
    subject: "Welcome to GoHyred 🚀",
    html: baseLayout(content),
  };
}

// ─── Job Alert Email ──────────────────────────────────────────────────────────

export interface JobAlertItem {
  id: string;
  title: string;
  company: string;
  location: string;
  matchScore: number;
  salary?: string;
}

export function buildJobAlertEmail(
  userName: string,
  jobs: JobAlertItem[],
): { subject: string; html: string } {
  const safeName = escapeHtml(userName || "there");
  const jobCount = jobs.length;

  // Build job cards
  let jobCardsHtml = "";
  for (const job of jobs) {
    const safeTitle = escapeHtml(job.title);
    const safeCompany = escapeHtml(job.company);
    const safeLocation = escapeHtml(job.location || "Remote");
    const safeSalary = job.salary ? escapeHtml(job.salary) : "";
    const jobUrl = `${SITE_URL}/jobs/${job.id}`;

    const scoreColor =
      job.matchScore >= 85
        ? "#10b981"
        : job.matchScore >= 60
          ? "#6366f1"
          : "#f59e0b";

    jobCardsHtml += `
      <table cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:16px;">
        <tr>
          <td style="padding:20px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:12px;">
            <table cellpadding="0" cellspacing="0" width="100%">
              <tr>
                <td>
                  <p style="margin:0 0 4px;font-size:17px;font-weight:700;color:#1e293b;">${safeTitle}</p>
                  <p style="margin:0 0 8px;font-size:14px;color:#64748b;">${safeCompany}</p>
                  <table cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="padding-right:16px;">
                        <p style="margin:0;font-size:13px;color:#64748b;">📍 ${safeLocation}</p>
                      </td>
                      ${safeSalary ? `<td><p style="margin:0;font-size:13px;color:#64748b;">💰 ${safeSalary}</p></td>` : ""}
                    </tr>
                  </table>
                </td>
                <td align="right" valign="top">
                  <div style="display:inline-block;padding:6px 14px;background:${scoreColor}15;color:${scoreColor};font-size:13px;font-weight:700;border-radius:8px;border:1px solid ${scoreColor}30;">
                    ${job.matchScore}% match
                  </div>
                </td>
              </tr>
              <tr>
                <td colspan="2" style="padding-top:14px;">
                  <a href="${jobUrl}" style="display:inline-block;padding:10px 24px;background:#6366f1;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;border-radius:8px;">
                    View Job →
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>`;
  }

  const content = `
    <h1 style="margin:0 0 8px;font-size:24px;font-weight:700;color:#1e293b;">New Jobs Matching Your Profile 🚀</h1>
    <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6;">
      Hey ${safeName}, we found <strong style="color:#1e293b;">${jobCount} new job${jobCount > 1 ? "s" : ""}</strong> that match your skills and preferences.
    </p>

    <h2 style="margin:0 0 16px;font-size:18px;font-weight:600;color:#1e293b;">Jobs Matching You</h2>
    ${jobCardsHtml}

    <!-- Universal International Section -->
    <table cellpadding="0" cellspacing="0" width="100%" style="margin-top:24px;">
      <tr>
        <td style="padding:20px;background:linear-gradient(135deg,#eff6ff,#f0fdf4);border:1px solid #e0e7ff;border-radius:12px;">
          <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#1e293b;">🌎 Looking Beyond Your Location?</p>
          <p style="margin:0 0 16px;font-size:14px;color:#64748b;line-height:1.5;">
            Best international remote and onsite jobs are also being added on GoHyred. Explore more opportunities and find your next role.
          </p>
          <a href="${SITE_URL}/jobs" style="display:inline-block;padding:10px 24px;background:#6366f1;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;border-radius:8px;">
            Explore All Jobs →
          </a>
        </td>
      </tr>
    </table>
  `;

  return {
    subject: `New Jobs Matching Your Profile 🚀`,
    html: baseLayout(content),
  };
}
