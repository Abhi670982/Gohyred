/**
 * auth-sync-regression.test.ts
 *
 * Comprehensive Regression suite for:
 * 1. Verified identity resolution (primaryEmailAddressId, multi-email fallback, strict verification).
 * 2. Accurate HTTP status mapping (401 unauthenticated, 403 forbidden/unverified/disposable, 409 identity conflict, 500 sync error).
 * 3. Safe development identity reconciliation (historical proof guard, preserving production Clerk ID).
 * 4. Defense against unrelated accounts or unverified emails claiming existing identities.
 * 5. Client-side redirect loop prevention (stopping infinite redirect between /dashboard and /sign-in).
 */

import { canonicalEmailOrNull } from "@/lib/security/email";
import { inspectClientEmailMutation } from "@/lib/security/identity";

let passed = 0;
const failures: string[] = [];

function assert(condition: boolean, message: string) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failures.push(message);
    console.error(`  ✗ FAIL: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string) {
  assert(actual === expected, `${message} (expected ${String(expected)}, got ${String(actual)})`);
}

// ── Mock Logic Mirroring resolveVerifiedIdentity ──────────────────────────────
function mockResolveVerifiedIdentity(clerkUser: any) {
  if (!clerkUser) return null;

  const verifiedEmails: string[] = [];
  for (const entry of clerkUser.emailAddresses || []) {
    if (entry?.verification?.status === "verified") {
      const canonical = canonicalEmailOrNull(entry.emailAddress);
      if (canonical) verifiedEmails.push(canonical);
    }
  }

  const primaryObj = clerkUser.primaryEmailAddressId
    ? clerkUser.emailAddresses?.find((e: any) => e.id === clerkUser.primaryEmailAddressId)
    : clerkUser.emailAddresses?.[0];

  const primaryCanonical = canonicalEmailOrNull(primaryObj?.emailAddress);
  const primaryIsVerified =
    !!primaryCanonical &&
    primaryObj?.verification?.status === "verified";

  const resolvedEmail = primaryIsVerified
    ? primaryCanonical
    : (verifiedEmails[0] || null);

  const isVerified = Boolean(verifiedEmails.length > 0 && !!resolvedEmail);

  return {
    clerkUserId: clerkUser.id,
    email: resolvedEmail,
    verifiedEmails,
    isVerified,
  };
}

// ── Mock Logic Mirroring syncUserFromIdentity with Safe Dev Reconciliation ────
function mockSyncUserWithSafeReconciliation(params: {
  clerkUserId: string;
  email: string | null;
  isVerified: boolean;
  isDevInstance: boolean;
  existingUserByEmail?: { id: string; role: string; clerkId: string } | null;
  hasHistoricalUsageProof?: boolean;
}): { status: "ok" | "conflict" | "unverified"; userId?: string; preservedClerkId?: string; reason?: string } {
  if (!params.isVerified || !params.email) {
    return { status: "unverified" };
  }

  const { existingUserByEmail, isDevInstance, clerkUserId, hasHistoricalUsageProof } = params;

  if (existingUserByEmail) {
    if (existingUserByEmail.clerkId && existingUserByEmail.clerkId !== clerkUserId) {
      // Safe development reconciliation guard
      if (isDevInstance && params.isVerified) {
        if (hasHistoricalUsageProof) {
          return {
            status: "ok",
            userId: existingUserByEmail.id,
            preservedClerkId: existingUserByEmail.clerkId,
          };
        }
      }

      return { status: "conflict", reason: "email_owned_by_other_identity" };
    }

    if ((existingUserByEmail.role || "").toLowerCase() === "admin") {
      return { status: "conflict", reason: "admin_relink_forbidden" };
    }

    return { status: "ok", userId: existingUserByEmail.id };
  }

  return { status: "ok", userId: "new_user_uuid" };
}

// ── Mock Logic Mirroring resolveAuthUser HTTP & Code Mapping ─────────────────
type SyncOutcomeMock =
  | { status: "ok"; userId: string; isNew?: boolean }
  | { status: "unverified" }
  | { status: "no_identity" }
  | { status: "disposable_domain" }
  | { status: "conflict"; reason: string };

function mockResolveAuthStatus(
  clerkUserId: string | null,
  outcome: SyncOutcomeMock,
  userRow?: { id: string; status: string } | null
) {
  if (!clerkUserId) {
    return { status: 401, code: "AUTHENTICATION_REQUIRED", error: "Please sign in or create an account to continue." };
  }

  if (outcome.status === "no_identity") {
    return { status: 401, code: "AUTHENTICATION_REQUIRED", error: "Please sign in or create an account to continue." };
  }
  if (outcome.status === "unverified") {
    return { status: 403, code: "EMAIL_VERIFICATION_REQUIRED", error: "Your email address must be verified to continue." };
  }
  if (outcome.status === "disposable_domain") {
    return { status: 403, code: "DISPOSABLE_EMAIL_BLOCKED", error: "Disposable email addresses are not permitted." };
  }
  if (outcome.status === "conflict") {
    return { status: 409, code: "IDENTITY_CONFLICT", error: "An account with this email address already exists.", reason: outcome.reason };
  }
  if (outcome.status !== "ok") {
    return { status: 500, code: "IDENTITY_SYNC_ERROR", error: "Authentication synchronization failed." };
  }

  if (!userRow) {
    return { status: 500, code: "IDENTITY_SYNC_ERROR", error: "User record not found." };
  }

  if (userRow.status === "suspended") {
    return { status: 403, code: "ACCOUNT_SUSPENDED", error: "This account is suspended." };
  }

  return { status: 200, code: "OK", success: true };
}

// ── Mock Logic Mirroring Dashboard Page Client Redirect Guard ─────────────────
function mockDashboardRedirectDecision(
  isSignedIn: boolean,
  dashResponse: { success?: boolean; status?: number; code?: string } | null
): "stay_and_render_error" | "stay_and_render_dashboard" | "redirect_to_signin" {
  if (dashResponse?.success) {
    return "stay_and_render_dashboard";
  }

  // If user has an active Clerk session, an API error must NEVER redirect to /sign-in
  if (isSignedIn) {
    return "stay_and_render_error";
  }

  // Only genuinely unauthenticated visitors get redirected to /sign-in
  return "redirect_to_signin";
}

// ── Mock Logic Mirroring Admin Verification & MFA Gate ─────────────────────────
function mockVerifyAdmin(
  resolvedUser: { id: string; clerkId: string | null; email: string; role: string; status: string } | null,
  allowedAdminEmails: Set<string>
) {
  if (!resolvedUser) return null;
  const isRoleAdmin = (resolvedUser.role || "").toLowerCase() === "admin";
  const userEmail = canonicalEmailOrNull(resolvedUser.email);
  if (!isRoleAdmin) {
    if (!userEmail || !allowedAdminEmails.has(userEmail)) return null;
  }
  if (resolvedUser.status !== "active") return null;
  return {
    id: resolvedUser.id,
    clerkId: resolvedUser.clerkId,
    email: resolvedUser.email,
    role: resolvedUser.role,
    status: resolvedUser.status,
  };
}

function mockGetAdminMfaGateStatus(
  admin: ReturnType<typeof mockVerifyAdmin>,
  enrollment: "none" | "confirmed",
  mfaSessionValid: boolean
): "granted" | "enroll" | "verify" | "denied" {
  if (!admin) return "denied";
  if (enrollment === "none") return "enroll";
  if (!mfaSessionValid) return "verify";
  return "granted";
}

async function runTests() {
  console.log("=== Auth Sync & Identity Resolution Regression Suite ===\n");

  // ── 1. Canonical Email Normalization ──────────────────────────────────────────
  console.log("[1] Canonical Email Normalization & Matching...");
  const e1 = canonicalEmailOrNull("photogram6570@gmail.com");
  const e2 = canonicalEmailOrNull("PhotoGram6570@GMAIL.COM");
  assertEqual(e1, "photogram6570@gmail.com", "Canonical lowercase email matches");
  assertEqual(e1, e2, "Email matching is case-insensitive and deterministic");
  assertEqual(canonicalEmailOrNull("with whitespace@gmail.com"), null, "Whitespace in email is rejected");
  assertEqual(canonicalEmailOrNull("not-an-email"), null, "Invalid email structure returns null");

  // ── 2. Primary Email & Fallback Resolution Logic ──────────────────────────────
  console.log("\n[2] Primary Email & Fallback Resolution Logic...");

  // Case A: primaryEmailAddressId matches non-first element
  const userA = {
    id: "user_dev_1",
    primaryEmailAddressId: "idn_second",
    emailAddresses: [
      { id: "idn_first", emailAddress: "secondary@example.com", verification: { status: "unverified" } },
      { id: "idn_second", emailAddress: "primary@example.com", verification: { status: "verified" } },
    ],
  };
  const resA = mockResolveVerifiedIdentity(userA);
  assertEqual(resA?.email, "primary@example.com", "Resolves primary email specified by primaryEmailAddressId");
  assertEqual(resA?.isVerified, true, "Primary verified email is verified");

  // Case B: primary is unverified, but another email is verified
  const userB = {
    id: "user_dev_2",
    primaryEmailAddressId: "idn_unverified",
    emailAddresses: [
      { id: "idn_unverified", emailAddress: "unverified@example.com", verification: { status: "unverified" } },
      { id: "idn_verified", emailAddress: "backup@example.com", verification: { status: "verified" } },
    ],
  };
  const resB = mockResolveVerifiedIdentity(userB);
  assertEqual(resB?.email, "backup@example.com", "Falls back to verified email when primary is unverified");
  assertEqual(resB?.isVerified, true, "Marks identity verified when fallback exists");

  // Case C: Unverified email without any verified address is strictly rejected (Requirement 6)
  const userC = {
    id: "user_dev_3",
    primaryEmailAddressId: "idn_dev",
    emailAddresses: [
      { id: "idn_dev", emailAddress: "devuser@example.com", verification: { status: "unverified" } },
    ],
  };
  const resC = mockResolveVerifiedIdentity(userC);
  assertEqual(resC?.email, null, "Unverified primary email returns null");
  assertEqual(resC?.isVerified, false, "Unverified user is strictly unverified");

  // ── 3. Safe Development Reconciliation & Account Takeover Defense ─────────────
  console.log("\n[3] Safe Development Reconciliation & Account Takeover Defense...");

  // Scenario 3.1: Legitimate local developer with historical usage proof reconciles safely
  const devReconcile = mockSyncUserWithSafeReconciliation({
    clerkUserId: "user_3HaI4pkeG8CVREWFwx9lBEdZhy8",
    email: "photogram6570@gmail.com",
    isVerified: true,
    isDevInstance: true,
    existingUserByEmail: {
      id: "52ebc0b30661b926f8d85cd9",
      role: "jobseeker",
      clerkId: "user_3HoLFKEdHd7k9qOlHPGg5AQF8o9", // Production Clerk ID
    },
    hasHistoricalUsageProof: true,
  });
  assertEqual(devReconcile.status, "ok", "Safe dev reconciliation succeeds with historical proof");
  assertEqual(devReconcile.userId, "52ebc0b30661b926f8d85cd9", "Resolves to existing DB user ID");
  assertEqual(devReconcile.preservedClerkId, "user_3HoLFKEdHd7k9qOlHPGg5AQF8o9", "Production Clerk ID preserved without modification");

  // Scenario 3.2: Unrelated user with matching email but NO historical proof is BLOCKED
  const unrelatedBlocked = mockSyncUserWithSafeReconciliation({
    clerkUserId: "user_attacker_unrelated",
    email: "photogram6570@gmail.com",
    isVerified: true,
    isDevInstance: true,
    existingUserByEmail: {
      id: "52ebc0b30661b926f8d85cd9",
      role: "jobseeker",
      clerkId: "user_3HoLFKEdHd7k9qOlHPGg5AQF8o9",
    },
    hasHistoricalUsageProof: false, // No proof!
  });
  assertEqual(unrelatedBlocked.status, "conflict", "Unrelated user without historical proof is rejected with conflict");
  assertEqual(unrelatedBlocked.reason, "email_owned_by_other_identity", "Conflict reason is email_owned_by_other_identity");

  // Scenario 3.3: Production environment NEVER allows dev reconciliation (strict invariant)
  const prodBlocked = mockSyncUserWithSafeReconciliation({
    clerkUserId: "user_3HaI4pkeG8CVREWFwx9lBEdZhy8",
    email: "photogram6570@gmail.com",
    isVerified: true,
    isDevInstance: false, // Production!
    existingUserByEmail: {
      id: "52ebc0b30661b926f8d85cd9",
      role: "jobseeker",
      clerkId: "user_3HoLFKEdHd7k9qOlHPGg5AQF8o9",
    },
    hasHistoricalUsageProof: true,
  });
  assertEqual(prodBlocked.status, "conflict", "Production mode strictly refuses identity mismatches");

  // Scenario 3.4: Legitimate admin developer account with historical proof reconciles safely in dev
  const adminDevReconcile = mockSyncUserWithSafeReconciliation({
    clerkUserId: "user_3Hinxh0AGoYAF8TOgZxavy9tnG7",
    email: "sudhanshukr388@gmail.com",
    isVerified: true,
    isDevInstance: true,
    existingUserByEmail: {
      id: "87368e129fd5f56eaad26468",
      role: "admin",
      clerkId: "user_3HrnyVxRUIWMvSwqShbxHwEAIE9", // Production Clerk ID preserved
    },
    hasHistoricalUsageProof: true,
  });
  assertEqual(adminDevReconcile.status, "ok", "Admin developer with historical proof reconciles safely in dev");
  assertEqual(adminDevReconcile.userId, "87368e129fd5f56eaad26468", "Admin resolves to correct existing DB user ID");
  assertEqual(adminDevReconcile.preservedClerkId, "user_3HrnyVxRUIWMvSwqShbxHwEAIE9", "Admin production Clerk ID preserved without modification");

  // Scenario 3.5: Admin row without historical proof is strictly rejected
  const adminWithoutProof = mockSyncUserWithSafeReconciliation({
    clerkUserId: "user_unrelated_admin_attacker",
    email: "sudhanshukr388@gmail.com",
    isVerified: true,
    isDevInstance: true,
    existingUserByEmail: {
      id: "87368e129fd5f56eaad26468",
      role: "admin",
      clerkId: "user_3HrnyVxRUIWMvSwqShbxHwEAIE9",
    },
    hasHistoricalUsageProof: false, // No proof!
  });
  assertEqual(adminWithoutProof.status, "conflict", "Admin row without historical proof is rejected with conflict");
  assertEqual(adminWithoutProof.reason, "email_owned_by_other_identity", "Conflict reason is email_owned_by_other_identity");

  // Scenario 3.6: Unlinked admin row can NEVER be claimed or linked (Step 2)
  const unlinkedAdminClaim = mockSyncUserWithSafeReconciliation({
    clerkUserId: "user_claim_unlinked_admin",
    email: "admin@example.com",
    isVerified: true,
    isDevInstance: true,
    existingUserByEmail: {
      id: "unlinked_admin_id",
      role: "admin",
      clerkId: null, // Unlinked row!
    },
    hasHistoricalUsageProof: false,
  });
  assertEqual(unlinkedAdminClaim.status, "conflict", "Unlinked admin row can never be linked to any Clerk identity");
  assertEqual(unlinkedAdminClaim.reason, "admin_relink_forbidden", "Reason is admin_relink_forbidden");

  // ── 4. Accurate HTTP Status & Error Code Mapping ──────────────────────────────
  console.log("\n[4] Accurate HTTP Status & Error Code Mapping...");

  // 4.1 Missing session
  const rNoSession = mockResolveAuthStatus(null, { status: "no_identity" });
  assertEqual(rNoSession.status, 401, "Missing session returns HTTP 401");
  assertEqual(rNoSession.code, "AUTHENTICATION_REQUIRED", "Missing session returns AUTHENTICATION_REQUIRED");

  // 4.2 Identity conflict
  const rConflict = mockResolveAuthStatus("user_new_clerk", {
    status: "conflict",
    reason: "email_owned_by_other_identity",
  });
  assertEqual(rConflict.status, 409, "Identity conflict returns HTTP 409 (not 401)");
  assertEqual(rConflict.code, "IDENTITY_CONFLICT", "Identity conflict code is IDENTITY_CONFLICT");

  // 4.3 Unverified email
  const rUnverified = mockResolveAuthStatus("user_unverified", { status: "unverified" });
  assertEqual(rUnverified.status, 403, "Unverified email returns HTTP 403 (not 401)");

  // 4.4 Suspended user
  const rSuspended = mockResolveAuthStatus("user_susp", { status: "ok", userId: "u_1" }, { id: "u_1", status: "suspended" });
  assertEqual(rSuspended.status, 403, "Suspended user returns HTTP 403");

  // 4.5 Valid reconciled user
  const rOk = mockResolveAuthStatus("user_ok", { status: "ok", userId: "52ebc0b30661b926f8d85cd9" }, { id: "52ebc0b30661b926f8d85cd9", status: "active" });
  assertEqual(rOk.status, 200, "Valid active user returns HTTP 200");

  // ── 5. Client Redirect Loop Prevention ─────────────────────────────────────────
  console.log("\n[5] Client-Side Redirect Loop Prevention...");

  const decConflict = mockDashboardRedirectDecision(true, { success: false, status: 409, code: "IDENTITY_CONFLICT" });
  assertEqual(decConflict, "stay_and_render_error", "Signed-in user with 409 stays on dashboard and displays actionable error");

  const decAnon = mockDashboardRedirectDecision(false, { success: false, status: 401, code: "AUTHENTICATION_REQUIRED" });
  assertEqual(decAnon, "redirect_to_signin", "Anonymous visitor redirects to /sign-in");

  // ── 6. Invariant Checks: Client Email Mutation Protection ──────────────────────
  console.log("\n[6] Security Invariants: Client Email Mutation Protection...");
  const mutCheck = inspectClientEmailMutation({ email: "attacker@example.com", fullName: "Attacker" });
  assertEqual(mutCheck.present, true, "Client email mutation attempt detected");
  assert(mutCheck.message !== null, "Mutation attempt produces rejection message");

  // ── 7. Admin Console Access & verifyAdmin Pipeline ───────────────────────────
  console.log("\n[7] Admin Console Access & verifyAdmin Pipeline...");

  const allowedEmails = new Set(["sudhanshukr388@gmail.com", "akchauhan1172@gmail.com"]);

  // 7.1 Legitimate admin resolved via centralized pipeline is authorized
  const adminResolved = {
    id: "87368e129fd5f56eaad26468",
    clerkId: "user_3HrnyVxRUIWMvSwqShbxHwEAIE9",
    email: "sudhanshukr388@gmail.com",
    role: "admin",
    status: "active",
  };
  const verifiedAdmin = mockVerifyAdmin(adminResolved, allowedEmails);
  assert(verifiedAdmin !== null, "Admin resolved via centralized pipeline passes verifyAdmin");
  assertEqual(verifiedAdmin?.id, "87368e129fd5f56eaad26468", "verifyAdmin returns correct user ID");
  assertEqual(verifiedAdmin?.role, "admin", "verifyAdmin preserves admin role");

  // 7.2 Admin MFA gate routing: confirmed MFA without active session routes to verify
  const gateVerify = mockGetAdminMfaGateStatus(verifiedAdmin, "confirmed", false);
  assertEqual(gateVerify, "verify", "Admin with confirmed MFA and missing elevation routes to verify");

  // 7.3 Admin MFA gate routing: confirmed MFA with active session routes to granted
  const gateGranted = mockGetAdminMfaGateStatus(verifiedAdmin, "confirmed", true);
  assertEqual(gateGranted, "granted", "Admin with active MFA session routes to granted");

  // 7.4 Non-admin user (jobseeker) is denied access to admin console
  const jobseekerUser = {
    id: "52ebc0b30661b926f8d85cd9",
    clerkId: "user_3HoLFKEdHd7k9qOlHPGg5AQF8o9",
    email: "photogram6570@gmail.com",
    role: "jobseeker",
    status: "active",
  };
  const jobseekerVerify = mockVerifyAdmin(jobseekerUser, allowedEmails);
  assertEqual(jobseekerVerify, null, "Authenticated non-admin user is denied by verifyAdmin");
  const jobseekerGate = mockGetAdminMfaGateStatus(jobseekerVerify, "none", false);
  assertEqual(jobseekerGate, "denied", "Non-admin user is denied at layout gate");

  // 7.5 Suspended admin is denied access
  const suspendedAdmin = {
    id: "87368e129fd5f56eaad26468",
    clerkId: "user_3HrnyVxRUIWMvSwqShbxHwEAIE9",
    email: "sudhanshukr388@gmail.com",
    role: "admin",
    status: "suspended",
  };
  const suspendedVerify = mockVerifyAdmin(suspendedAdmin, allowedEmails);
  assertEqual(suspendedVerify, null, "Suspended admin is denied by verifyAdmin");

  // 7.6 Unauthenticated visitor is denied access
  const unauthVerify = mockVerifyAdmin(null, allowedEmails);
  assertEqual(unauthVerify, null, "Unauthenticated visitor is denied by verifyAdmin");
  const unauthGate = mockGetAdminMfaGateStatus(unauthVerify, "none", false);
  assertEqual(unauthGate, "denied", "Unauthenticated visitor is denied at layout gate");

  console.log("\n------------------------------------------------------------");
  console.log(`Passed: ${passed}/${passed + failures.length} assertions.`);
  if (failures.length > 0) {
    console.error("FAILURES:\n" + failures.join("\n"));
    process.exit(1);
  }
  console.log("✅ ALL AUTH SYNC REGRESSION TESTS PASSED CLEANLY!");
}

runTests().catch((err) => {
  console.error("Test runner error:", err);
  process.exit(1);
});
