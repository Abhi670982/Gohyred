import { NextRequest, NextResponse } from "next/server";
import { getResendClient, RESEND_FROM_EMAIL } from "@/lib/notifications/resend-client";

export const dynamic = "force-dynamic";

interface FeedbackPayload {
  source: string;
  usageFrequency: string;
  purposes: string[];
  featureWish: string;
}

function escapeHtml(text: string): string {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

const SOURCE_LABELS: Record<string, string> = {
  startup_radar: "Startup Radar",
  jobs: "Jobs Page",
};

export async function POST(req: NextRequest) {
  try {
    const body: FeedbackPayload = await req.json();
    const { source = "unknown", usageFrequency, purposes, featureWish } = body;

    // Validate required fields
    if (!usageFrequency || typeof usageFrequency !== "string" || usageFrequency.trim() === "") {
      return NextResponse.json(
        { success: false, error: "Please select how often you use Gohyred." },
        { status: 400 }
      );
    }

    if (!Array.isArray(purposes) || purposes.length === 0) {
      return NextResponse.json(
        { success: false, error: "Please select at least one option." },
        { status: 400 }
      );
    }

    // Sanitize inputs
    const cleanFrequency = escapeHtml(usageFrequency.trim());
    const cleanPurposes = purposes.map(p => escapeHtml(p.trim())).filter(Boolean);
    const cleanWish = featureWish ? escapeHtml(featureWish.trim().slice(0, 2000)) : "";
    const sourceLabel = SOURCE_LABELS[source] || escapeHtml(source);

    // Build email HTML
    const purposeList = cleanPurposes
      .map(p => `<li style="padding:4px 0;color:#4b5563;">${p}</li>`)
      .join("");

    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
        <h2 style="color:#1e293b;margin:0 0 20px;font-size:22px;font-weight:700;">${sourceLabel} — New User Feedback</h2>

        <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
          <tr>
            <td style="padding:10px 0;font-weight:600;color:#374151;width:180px;vertical-align:top;">Usage frequency:</td>
            <td style="padding:10px 0;color:#4b5563;">${cleanFrequency}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;font-weight:600;color:#374151;vertical-align:top;">What brings them here:</td>
            <td style="padding:10px 0;color:#4b5563;">
              <ul style="margin:0;padding-left:18px;">${purposeList}</ul>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 0;font-weight:600;color:#374151;vertical-align:top;">What they would love to see:</td>
            <td style="padding:10px 0;color:#4b5563;">${cleanWish || "<em>No response</em>"}</td>
          </tr>
        </table>

        <hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0;" />

        <p style="font-size:11px;color:#9ca3af;text-align:center;margin:0;">
          Submitted from: Gohyred ${sourceLabel}
        </p>
      </div>
    `;

    // Send via existing Resend integration
    const client = getResendClient();
    if (!client) {
      return NextResponse.json(
        { success: false, error: "Email service not configured." },
        { status: 500 }
      );
    }

    const result = await client.emails.send({
      from: RESEND_FROM_EMAIL,
      to: ["akchauhan1172@gmail.com"],
      subject: `${sourceLabel} — New User Feedback`,
      html,
    });

    if (result.error) {
      console.error("[Feedback] Resend error:", result.error);
      return NextResponse.json(
        { success: false, error: "Failed to send feedback. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("[Feedback] Error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
