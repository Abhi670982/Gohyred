import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getResendClient, RESEND_FROM_EMAIL } from "@/lib/notifications/resend-client";

export const dynamic = "force-dynamic";

function escapeHtml(text: string): string {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function isValidUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // Validate required fields
    const required = [
      "companyName", "companyWebsite", "companyEmail", "description",
      "adTitle", "adDescription", "destinationUrl",
      "startDate", "endDate", "contactName", "contactEmail",
    ];
    for (const field of required) {
      if (!body[field] || typeof body[field] !== "string" || !body[field].trim()) {
        return NextResponse.json(
          { success: false, error: `Missing required field: ${field}` },
          { status: 400 }
        );
      }
    }

    // Validate URLs
    if (!isValidUrl(body.companyWebsite.trim())) {
      return NextResponse.json({ success: false, error: "Invalid company website URL" }, { status: 400 });
    }
    if (!isValidUrl(body.destinationUrl.trim())) {
      return NextResponse.json({ success: false, error: "Invalid destination URL" }, { status: 400 });
    }

    // Validate dates
    const startDate = new Date(body.startDate);
    const endDate = new Date(body.endDate);
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return NextResponse.json({ success: false, error: "Invalid dates" }, { status: 400 });
    }
    // Set startDate to start of day and endDate to end of day
    startDate.setHours(0, 0, 0, 0);
    endDate.setHours(23, 59, 59, 999);

    if (endDate <= startDate) {
      return NextResponse.json({ success: false, error: "End date must be on or after start date" }, { status: 400 });
    }

    // Validate email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(body.companyEmail.trim())) {
      return NextResponse.json({ success: false, error: "Invalid company email" }, { status: 400 });
    }
    if (!emailRegex.test(body.contactEmail.trim())) {
      return NextResponse.json({ success: false, error: "Invalid contact email" }, { status: 400 });
    }

    // Sanitize
    const clean = (s: string) => escapeHtml(s.trim().slice(0, 2000));

    // Create request
    const request = await prisma.advertisingRequest.create({
      data: {
        companyName: clean(body.companyName),
        companyWebsite: body.companyWebsite.trim(),
        companyEmail: body.companyEmail.trim().toLowerCase(),
        companyPhone: body.companyPhone ? clean(body.companyPhone) : null,
        logoUrl: body.logoUrl || null,
        description: clean(body.description),
        industry: body.industry ? clean(body.industry) : null,
        location: body.location ? clean(body.location) : null,
        linkedinUrl: body.linkedinUrl || null,
        adTitle: clean(body.adTitle),
        adDescription: clean(body.adDescription),
        ctaText: body.ctaText ? clean(body.ctaText) : "Learn More",
        destinationUrl: body.destinationUrl.trim(),
        bannerUrl: body.bannerUrl || null,
        placement: body.placement || "both",
        startDate,
        endDate,
        status: "PENDING",
      },
    });

    // Send admin email via Resend
    try {
      const client = getResendClient();
      if (client) {
        const placementLabel = body.placement === "startup-radar" ? "Startup Radar"
          : body.placement === "jobs" ? "Jobs Page" : "Both";

        const html = `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
            <h2 style="color:#1e293b;margin:0 0 20px;font-size:22px;font-weight:700;">New Gohyred Advertising Request</h2>
            <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;width:140px;">Company:</td><td style="padding:8px 0;color:#4b5563;">${escapeHtml(body.companyName)}</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">Website:</td><td style="padding:8px 0;color:#4b5563;"><a href="${escapeHtml(body.companyWebsite)}" style="color:#4f46e5;">${escapeHtml(body.companyWebsite)}</a></td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">Contact:</td><td style="padding:8px 0;color:#4b5563;">${escapeHtml(body.contactName)} (${escapeHtml(body.contactEmail)})</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">Industry:</td><td style="padding:8px 0;color:#4b5563;">${escapeHtml(body.industry || "N/A")}</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">Location:</td><td style="padding:8px 0;color:#4b5563;">${escapeHtml(body.location || "N/A")}</td></tr>
            </table>
            <h3 style="color:#1e293b;margin:0 0 12px;font-size:16px;">Advertisement</h3>
            <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;width:140px;">Title:</td><td style="padding:8px 0;color:#4b5563;">${escapeHtml(body.adTitle)}</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">Description:</td><td style="padding:8px 0;color:#4b5563;">${escapeHtml(body.adDescription)}</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">CTA:</td><td style="padding:8px 0;color:#4b5563;">${escapeHtml(body.ctaText || "Learn More")}</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">Destination:</td><td style="padding:8px 0;color:#4b5563;"><a href="${escapeHtml(body.destinationUrl)}" style="color:#4f46e5;">${escapeHtml(body.destinationUrl)}</a></td></tr>
            </table>
            <h3 style="color:#1e293b;margin:0 0 12px;font-size:16px;">Campaign</h3>
            <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;width:140px;">Placement:</td><td style="padding:8px 0;color:#4b5563;">${placementLabel}</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">Start Date:</td><td style="padding:8px 0;color:#4b5563;">${startDate.toLocaleDateString("en-IN")}</td></tr>
              <tr><td style="padding:8px 0;font-weight:600;color:#374151;">End Date:</td><td style="padding:8px 0;color:#4b5563;">${endDate.toLocaleDateString("en-IN")}</td></tr>
            </table>
            <hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0;" />
            <p style="font-size:12px;color:#9ca3af;text-align:center;">Request ID: ${request.id}</p>
          </div>
        `;

        await client.emails.send({
          from: RESEND_FROM_EMAIL,
          to: ["akchauhan1172@gmail.com"],
          subject: `New Gohyred Advertising Request — ${body.companyName}`,
          html,
        });
      }
    } catch (emailErr) {
      console.error("[Advertising] Email notification failed:", emailErr);
    }

    return NextResponse.json({ success: true, id: request.id });
  } catch (error: any) {
    console.error("[Advertising] Error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
