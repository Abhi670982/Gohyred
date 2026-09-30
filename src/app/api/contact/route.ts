import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendContactNotification } from "@/lib/email";
import sanitizeHtml from "sanitize-html";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { enforceIpRateLimit } from "@/lib/security/rate-limit";
import { safeErrorResponse } from "@/lib/security/require-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    // CSRF: this is an unauthenticated form that sends email, so a cross-site
    // submission must not be able to drive it.
    const csrf = assertTrustedOrigin(req);
    if (csrf) return csrf;

    // Rate limit: two horizons, both keyed on the TRUSTED client IP
    // (5 / 15 min and 20 / 24 h) so spacing requests out cannot defeat it.
    const shortLimit = await enforceIpRateLimit({ req, bucket: "contact-ip", rule: "contactIp" });
    if (shortLimit) return shortLimit;
    const dailyLimit = await enforceIpRateLimit({
      req,
      bucket: "contact-ip-daily",
      rule: "contactIpDaily",
    });
    if (dailyLimit) return dailyLimit;

    const body = await req.json();
    const { name, email, subject, message } = body;

    if (!name || !email || !subject || !message) {
      return NextResponse.json(
        { success: false, error: "All fields are required." },
        { status: 400 }
      );
    }

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedSubject = subject.trim();
    const trimmedMessage = message.trim();

    if (!trimmedName || !trimmedEmail || !trimmedSubject || !trimmedMessage) {
      return NextResponse.json(
        { success: false, error: "Fields cannot be blank." },
        { status: 400 }
      );
    }

    if (trimmedName.length > 100) {
      return NextResponse.json(
        { success: false, error: "Full name must be 100 characters or fewer." },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (trimmedEmail.length > 254) {
      return NextResponse.json(
        { success: false, error: "Email address must be 254 characters or fewer." },
        { status: 400 }
      );
    }
    if (!emailRegex.test(trimmedEmail)) {
      return NextResponse.json(
        { success: false, error: "Please provide a valid email address." },
        { status: 400 }
      );
    }

    if (trimmedSubject.length > 150) {
      return NextResponse.json(
        { success: false, error: "Subject must be 150 characters or fewer." },
        { status: 400 }
      );
    }

    if (trimmedMessage.length < 10) {
      return NextResponse.json(
        { success: false, error: "Message must be at least 10 characters." },
        { status: 400 }
      );
    }

    if (trimmedMessage.length > 1000) {
      return NextResponse.json(
        { success: false, error: "Message must be 1,000 characters or fewer." },
        { status: 400 }
      );
    }

    const cleanName = sanitizeHtml(trimmedName, { allowedTags: [], allowedAttributes: {} });
    const cleanSubject = sanitizeHtml(trimmedSubject, { allowedTags: [], allowedAttributes: {} });
    const cleanMessage = sanitizeHtml(trimmedMessage, { allowedTags: [], allowedAttributes: {} });

    const newMessage = await prisma.contactMessage.create({
      data: {
        name: cleanName,
        email: trimmedEmail,
        subject: cleanSubject,
        message: cleanMessage,
        status: "unread",
      }
    });

    let supportEmail = "akchauhan1172@gmail.com";
    try {
      const globalSettings = await prisma.settings.findUnique({
        where: { settingsId: "global" }
      });
      if (globalSettings && globalSettings.contactEmail) {
        supportEmail = globalSettings.contactEmail;
      }
    } catch (dbErr) {
      console.error("[Contact API] Error reading support email from settings:", dbErr);
    }

    try {
      await sendContactNotification({
        to: supportEmail,
        name: cleanName,
        email: trimmedEmail,
        subject: cleanSubject,
        message: cleanMessage,
      });
    } catch (emailErr) {
      console.error("[Contact API] Notification email failed:", emailErr);
    }

    return NextResponse.json({
      success: true,
      message: "Your message has been sent successfully. We'll get back to you as soon as possible.",
      data: { id: newMessage.id },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Something went wrong. Please try again later.");
  }
}
