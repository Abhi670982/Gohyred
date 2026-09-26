import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { verifyAdmin } from "@/lib/admin-auth";
import { getAdminMfaEnrollmentState, verifyAdminMfaSessionFromCookies } from "@/lib/admin-mfa";
import MfaVerifyForm from "./verify-form";

export const metadata: Metadata = {
  title: "Two-Step Verification – Gohyred Admin",
  robots: "noindex, nofollow",
};

export const dynamic = "force-dynamic";

/**
 * Second-factor challenge page.
 *
 * Security order (server-side, fail-closed):
 *   1. Authentication        — Clerk session (verifyAdmin)
 *   2. Admin authorization   — role + email allowlist (verifyAdmin)
 *   3. MFA routing           — only authorized admins reach this challenge
 *
 * Access rules (server-side):
 *  - Not an admin                    → redirect "/" (never leaks MFA state)
 *  - No credential (never enrolled)  → redirect "/admin-mfa/setup"
 *  - Already verified this session   → redirect "/admin-console/dashboard"
 *  - Enrolled, elevation missing     → show code form
 */
export default async function AdminMfaVerifyPage() {
  // Authorization FIRST — a non-admin never reaches MFA verification.
  const admin = await verifyAdmin();
  if (!admin) {
    redirect("/");
  }

  const state = await getAdminMfaEnrollmentState(admin.id);
  if (state === "none") {
    redirect("/admin-mfa/setup");
  }

  const mfa = await verifyAdminMfaSessionFromCookies();
  if (mfa.valid && mfa.session.userId === admin.id) {
    redirect("/admin-console/dashboard");
  }

  return <MfaVerifyForm adminName={admin.fullName || admin.email} />;
}
