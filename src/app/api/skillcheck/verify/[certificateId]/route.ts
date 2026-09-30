import { NextRequest, NextResponse } from "next/server";
import { getPublicCertificate } from "@/lib/skillcheck/gov-queries";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ certificateId: string }> }
) {
  try {
    const { certificateId } = await ctx.params;
    const cert = await getPublicCertificate(certificateId);
    if (!cert || cert.status !== "active")
      return NextResponse.json(
        { verified: false, error: "Certificate not found or revoked" },
        { status: 404 }
      );
    // Public-safe fields only — no user ids, no emails.
    return NextResponse.json({
      verified: true,
      certificate: {
        number: cert.certificate_number,
        candidate_name: cert.candidate_name,
        skill_name: cert.skill_name,
        test_title: cert.test?.title ?? cert.skill_name,
        percentage: Number(cert.percentage),
        level: cert.level,
        issued_at: cert.issued_at,
      },
    });
  } catch (err: any) {
    console.error("[api/skillcheck/verify]", err?.message ?? err);
    return NextResponse.json(
      { verified: false, error: "Verification unavailable" },
      { status: 500 }
    );
  }
}
