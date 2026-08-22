import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import { sendWelcomeEmail } from "@/lib/notifications/email-sender";

export const dynamic = "force-dynamic";

function mapUser(u: any) {
  if (!u) return null;
  return {
    _id: u.id,
    clerkId: u.clerkId,
    email: u.email,
    fullName: u.fullName,
    profileImage: u.profileImage,
    role: u.role,
    status: u.status,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt
  };
}

export async function GET() {
  try {
    console.log("[WELCOME DEBUG] GET /api/users called");
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    console.log(`[WELCOME DEBUG] requireAuthUser returned: userId=${mongoUser.id}, _isNewUser=${mongoUser._isNewUser}`);

    const pgUser = await prisma.user.findUnique({
      where: { id: mongoUser.id }
    });

    console.log(`[WELCOME DEBUG] pgUser lookup: ${pgUser ? "found" : "NOT FOUND"}, email=${pgUser?.email || "EMPTY"}, welcomeEmailSent=${pgUser?.welcomeEmailSent ?? "N/A"}`);

    // ── Welcome email for users who haven't received one yet ──────────────
    // Check welcomeEmailSent (not _isNewUser) to handle race conditions where
    // another parallel API route created the user before this one ran.
    // sendWelcomeEmail() has its own idempotency check as a safety net.
    // This is a one-time blocking call (~1-2s) for reliability over speed.
    if (pgUser && !pgUser.welcomeEmailSent && pgUser.email) {
      console.log(`[WELCOME DEBUG] Welcome email pending — calling sendWelcomeEmail() for userId=${pgUser.id}...`);
      try {
        const emailSent = await sendWelcomeEmail(pgUser.id, pgUser.fullName, pgUser.email);
        console.log(`[WELCOME DEBUG] sendWelcomeEmail() returned: ${emailSent}`);
      } catch (emailErr: any) {
        console.error(`[WELCOME ERROR] sendWelcomeEmail() threw exception:`, emailErr.message);
      }
    } else {
      const reason = !pgUser ? "pgUser is null" : pgUser.welcomeEmailSent ? "welcomeEmailSent=true (already sent)" : "email is empty";
      console.log(`[WELCOME DEBUG] Welcome email skipped: ${reason}`);
    }

    return NextResponse.json({
      success: true,
      user: mapUser(pgUser || mongoUser),
    });
  } catch (error: unknown) {
    console.error("[WELCOME ERROR] GET /api/users exception:", error);
    return safeErrorResponse(error, "Failed to fetch user details");
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { fullName, email, profileImage } = body;
    
    const updateData: any = {};
    if (fullName !== undefined) {
      const trimmedName = String(fullName).trim().replace(/\s+/g, ' ');
      if (trimmedName.length < 2 || trimmedName.length > 100) {
        return NextResponse.json(
          { success: false, error: 'Full name must be between 2 and 100 characters' },
          { status: 400 }
        );
      }
      updateData.fullName = trimmedName;
    }
    if (email !== undefined) {
      const trimmedEmail = String(email).trim();
      if (trimmedEmail.length > 254) {
        return NextResponse.json(
          { success: false, error: 'Email address cannot exceed 254 characters' },
          { status: 400 }
        );
      }
      updateData.email = trimmedEmail;
    }
    if (profileImage !== undefined) updateData.profileImage = profileImage;

    const updatedPgUser = await prisma.user.update({
      where: { id: mongoUser.id },
      data: updateData
    });

    return NextResponse.json({
      success: true,
      user: mapUser(updatedPgUser),
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update user details");
  }
}