import { NextResponse } from "next/server";
import { getResendClient, RESEND_FROM_EMAIL } from "@/lib/notifications/resend-client";
import { z } from "zod";

const contactSchema = z.object({
  fullName: z.string().min(1, "Name is required").max(100),
  companyName: z.string().min(1, "Company name is required").max(100),
  email: z.string().email("Invalid email address").max(255),
  phone: z.string().max(50).optional(),
  website: z.string().max(255).optional(),
  linkedin: z.string().max(255).optional(),
  services: z.array(z.string()).max(20).optional(),
  projectStage: z.string().max(100).optional(),
  timeline: z.string().max(100).optional(),
  budget: z.string().max(100).optional(),
  preferredContact: z.string().max(100).optional(),
  description: z.string().min(1, "Description is required").max(5000),
  honeypot: z.string().max(0).optional(), // Must be empty
});

// Basic in-memory rate limiting map (IP -> timestamp array)
const rateLimitMap = new Map<string, number[]>();
const RATE_LIMIT_WINDOW = 60 * 60 * 1000; // 1 hour
const MAX_REQUESTS_PER_WINDOW = 5;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const requests = rateLimitMap.get(ip) || [];
  const validRequests = requests.filter((time) => now - time < RATE_LIMIT_WINDOW);
  if (validRequests.length >= MAX_REQUESTS_PER_WINDOW) {
    return true;
  }
  validRequests.push(now);
  rateLimitMap.set(ip, validRequests);
  return false;
}

export async function POST(req: Request) {
  try {
    const ip = req.headers.get("x-forwarded-for") || "unknown";
    if (isRateLimited(ip)) {
      return NextResponse.json(
        { success: false, message: "Too many requests. Please try again later." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const result = contactSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { success: false, message: "Invalid form data.", errors: result.error.flatten() },
        { status: 400 }
      );
    }

    const data = result.data;

    // Spam protection: check honeypot
    if (data.honeypot && data.honeypot.length > 0) {
      // Act like it succeeded to fool bots
      return NextResponse.json({ success: true });
    }

    const resend = getResendClient();
    if (!resend) {
      console.error("[Services Contact] Resend client not configured.");
      return NextResponse.json(
        { success: false, message: "Unable to send your inquiry right now." },
        { status: 500 }
      );
    }

    const adminEmail = process.env.CONTACT_EMAIL || "akchauhan1172@gmail.com";

    const emailHtml = `
      <h2>New Services Inquiry</h2>
      <p><strong>Client:</strong> ${data.fullName}</p>
      <p><strong>Company:</strong> ${data.companyName}</p>
      <p><strong>Email:</strong> ${data.email}</p>
      <p><strong>Phone:</strong> ${data.phone || "N/A"}</p>
      <p><strong>Website:</strong> ${data.website || "N/A"}</p>
      <p><strong>LinkedIn:</strong> ${data.linkedin || "N/A"}</p>
      <p><strong>Services Interested In:</strong> ${(data.services || []).join(", ") || "N/A"}</p>
      <p><strong>Project Stage:</strong> ${data.projectStage || "N/A"}</p>
      <p><strong>Timeline:</strong> ${data.timeline || "N/A"}</p>
      <p><strong>Budget:</strong> ${data.budget || "N/A"}</p>
      <p><strong>Preferred Contact:</strong> ${data.preferredContact || "N/A"}</p>
      <p><strong>Project Description:</strong></p>
      <p style="white-space: pre-wrap;">${data.description}</p>
      <p><strong>Submitted At:</strong> ${new Date().toISOString()}</p>
      <p><strong>Source:</strong> Gohyred Services Page</p>
    `;

    const { error } = await resend.emails.send({
      from: RESEND_FROM_EMAIL,
      to: adminEmail,
      replyTo: data.email,
      subject: "New Gohyred Services Inquiry",
      html: emailHtml,
    });

    if (error) {
      console.error("[Services Contact] Resend error:", error);
      return NextResponse.json(
        { success: false, message: "Unable to send your inquiry right now." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Services Contact] Server error:", error);
    return NextResponse.json(
      { success: false, message: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
