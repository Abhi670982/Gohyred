import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { verifyAdmin } from "@/lib/admin-auth";
import { getAdminMfaEnrollmentState, verifyAdminMfaSessionFromCookies } from "@/lib/admin-mfa";
import MfaSetupForm from "./setup-form";

export const metadata: Metadata = {
  title: "Two-Step Verification Setup – Gohyred Admin",
  robots: "noindex, nofollow",
};

export const dynamic = "force-dynamic";

/**
 * Admin MFA enrollment page.
 *
 * Security order (server-side, fail-closed):
 *   1. Authentication        — Clerk session (verifyAdmin)
 *   2. Admin authorization   — role + email allowlist (verifyAdmin)
 *   3. MFA routing           — enrollment/verify only AFTER authorization
 *
 * Access rules (server-side):
 *  - Not an admin            → redirect "/" (MFA pages never leak to non-admins)
 *  - Already enrolled+verified → redirect "/admin-console/dashboard"
 *  - Enrolled, not verified   → redirect "/admin-mfa/verify"
 *  - No credential / pending  → show enrollment (pending restarts enrollment)
 */
export default async function AdminMfaSetupPage() {
  // Authorization FIRST — a non-admin never reaches MFA enrollment.
  const admin = await verifyAdmin();
  if (!admin) {
    redirect("/");
  }

  const state = await getAdminMfaEnrollmentState(admin.id);

  if (state === "active") {
    const mfa = await verifyAdminMfaSessionFromCookies();
    if (mfa.valid && mfa.session.userId === admin.id) {
      redirect("/admin-console/dashboard");
    }
    redirect("/admin-mfa/verify");
  }

  return (
    <MfaSetupForm
      adminName={admin.fullName || admin.email}
      restart={state === "pending"}
    />
  );
}
