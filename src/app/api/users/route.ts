import { NextRequest, NextResponse, after } from "next/server";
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
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const pgUser = await prisma.user.findUnique({
      where: { id: mongoUser.id }
    });

    // ── Non-blocking welcome email for users who haven't received one yet ──
    // Uses Next.js after() to dispatch email delivery asynchronously in the
    // background without blocking the user fetch request.
    // sendWelcomeEmail() performs its own idempotency checks on DB.
    if (pgUser && !pgUser.welcomeEmailSent && pgUser.email) {
      const userId = pgUser.id;
      const fullName = pgUser.fullName;
      const email = pgUser.email;

      after(async () => {
        try {
          await sendWelcomeEmail(userId, fullName, email);
        } catch (emailErr: any) {
          console.error(`[Welcome Email Background] Failed for user ${userId}:`, emailErr?.message || emailErr);
        }
      });
    }

    return NextResponse.json({
      success: true,
      user: mapUser(pgUser || mongoUser),
    });
  } catch (error: unknown) {
    console.error("[Users API] GET /api/users exception:", error);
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