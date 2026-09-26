import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@clerk/nextjs/server";
import { getAdminMfaGateStatus } from "@/lib/admin-auth";
import AdminLayoutClient from "@/components/admin/AdminLayoutClient";

export const metadata: Metadata = {
  title: "Admin Dashboard – Gohyred",
  description: "Internal admin operations dashboard",
  robots: "noindex, nofollow",
};

/**
 * Single server-side chokepoint for ALL /admin-console/* pages.
 *
 * Security order (enforced here, fail-closed):
 *   1. Authentication        — Clerk session (verifyAdmin → auth())
 *   2. Admin authorization   — role + email allowlist (verifyAdmin)
 *   3. MFA enrollment        — unenrolled admins walked to /admin-mfa/setup
 *   4. MFA verification      — enrolled admins walked to /admin-mfa/verify
 *   5. Admin functionality   — children render only after all gates pass
 *
 * Non-admins NEVER reach an admin page and NEVER see an MFA prompt — they are
 * redirected to "/" before any MFA routing happens.
 */
export default async function AdminConsoleLayout({ children }: { children: React.ReactNode }) {
  // Centralized Layer 2 (admin) + Layer 3 (MFA elevation) gate.
  // Non-admins never render anything; admins without a confirmed enrollment
  // are walked into enrollment; enrolled admins must verify before access.
  const gate = await getAdminMfaGateStatus();

  if (gate.gate === "denied") {
    redirect("/");
  }
  if (gate.gate === "enroll") {
    redirect("/admin-mfa/setup");
  }
  if (gate.gate === "verify") {
    redirect("/admin-mfa/verify");
  }

  const clerkUser = await currentUser();
  const adminUser = {
    fullName: gate.admin.fullName || (clerkUser?.firstName ? `${clerkUser.firstName} ${clerkUser.lastName || ""}`.trim() : "Admin"),
    email: gate.admin.email || clerkUser?.emailAddresses[0]?.emailAddress || "",
    profileImage: gate.admin.profileImage || clerkUser?.imageUrl || "",
  };

  return (
    <AdminLayoutClient adminUser={adminUser}>
      {children}
    </AdminLayoutClient>
  );
}
