/**
 * Admin routing + authorization-order tests (dependency-free, no DB required).
 *
 * Verifies the /admin → /admin-console route migration and the mandatory
 * security order: Authentication → Admin authorization → MFA → Admin pages.
 *
 *   1. /admin-console is the canonical admin dashboard route
 *   2. /admin is fully removed (no directory, no 404-bypassing redirects)
 *   3. No component links, redirects, or navigates to "/admin/..." anymore
 *      (API namespaces /api/admin/* are intentionally allowed to remain)
 *   4. Middleware protects /admin-console + /admin-mfa and does NOT
 *      redirect non-admins to MFA pages
 *   5. MFA setup/verify pages call verifyAdmin() BEFORE any MFA routing
 *   6. admin-console layout gates: denied→"/", enroll→setup, verify→verify
 *   7. Old /admin references in tracking/analytics/robots stay blocked
 *
 * Run: npx tsx src/tests/admin-console-routing.test.ts
 */

import fs from "fs";
import path from "path";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), "src", rel), "utf-8");
}

async function run() {
  console.log("=== Admin Console Routing + Authorization-Order Tests ===\n");

  // ── 1. Canonical route exists, old route is gone ──────────────────────────
  console.log("[1] /admin-console is the canonical admin dashboard route...");
  assert(fs.existsSync(path.join(process.cwd(), "src/app/admin-console/layout.tsx")), "src/app/admin-console/layout.tsx must exist");
  assert(fs.existsSync(path.join(process.cwd(), "src/app/admin-console/dashboard/page.tsx")), "src/app/admin-console/dashboard/page.tsx must exist");
  assert(fs.existsSync(path.join(process.cwd(), "src/app/admin-console/page.tsx")), "src/app/admin-console/page.tsx must exist");
  assert(!fs.existsSync(path.join(process.cwd(), "src/app/admin")), "src/app/admin must NOT exist (old route fully removed)");
  const entry = readSrc("app/admin-console/page.tsx");
  assert(entry.includes('redirect("/admin-console/dashboard")'), "admin-console entry page must redirect to /admin-console/dashboard");
  console.log("✓ /admin-console/* present; /admin directory removed\n");

  // ── 2. No stale "/admin/..." page links remain ───────────────────────────
  console.log("[2] No stale /admin/* UI links or redirects remain...");
  const uiFiles = [
    "components/admin/AdminLayoutClient.tsx",
    "app/admin-console/dashboard/page.tsx",
    "app/admin-console/page.tsx",
    "app/admin-console/jobs/page.tsx",
    "app/admin-console/jobs/add/page.tsx",
    "app/admin-mfa/setup/page.tsx",
    "app/admin-mfa/setup/setup-form.tsx",
    "app/admin-mfa/verify/page.tsx",
    "app/admin-mfa/verify/verify-form.tsx",
  ];
  for (const f of uiFiles) {
    const content = readSrc(f);
    // Match page links ("/admin/..." or "/admin") but not /api/admin, /admin-console, /admin-mfa
    const stale = content.match(/["'`](\/admin(?!-)[^"'`]*|\/admin)["'`]/g) ?? [];
    assert(
      stale.length === 0,
      `${f} still references old "/admin..." route(s): ${stale.join(", ")}`
    );
  }
  console.log("✓ All admin UI files use /admin-console/* or /admin-mfa/* only\n");

  // ── 3. Server redirects target /admin-console ────────────────────────────
  console.log("[3] Server-side redirects target /admin-console...");
  const mfaSetupPage = readSrc("app/admin-mfa/setup/page.tsx");
  const mfaVerifyPage = readSrc("app/admin-mfa/verify/page.tsx");
  assert(mfaSetupPage.includes('redirect("/admin-console/dashboard")'), "MFA setup success must redirect to /admin-console/dashboard");
  assert(mfaVerifyPage.includes('redirect("/admin-console/dashboard")'), "MFA verify success must redirect to /admin-console/dashboard");
  assert(mfaSetupPage.includes('redirect("/")'), "MFA setup page must send non-admins to /");
  assert(mfaVerifyPage.includes('redirect("/")'), "MFA verify page must send non-admins to /");
  console.log("✓ MFA pages redirect verified admins to /admin-console/dashboard, non-admins to /\n");

  // ── 4. Authorization BEFORE MFA routing on the MFA pages ─────────────────
  console.log("[4] MFA pages verify admin authorization before MFA routing...");
  for (const f of ["app/admin-mfa/setup/page.tsx", "app/admin-mfa/verify/page.tsx"]) {
    const content = readSrc(f);
    const verifyIdx = content.indexOf("const admin = await verifyAdmin()");
    const redirectHomeIdx = content.indexOf('redirect("/")');
    const setupRedirectIdx = content.indexOf('redirect("/admin-mfa/setup")');
    const verifyRedirectIdx = content.indexOf('redirect("/admin-mfa/verify")');
    assert(verifyIdx !== -1, `${f} must call verifyAdmin()`);
    assert(redirectHomeIdx !== -1 && redirectHomeIdx > verifyIdx, `${f} must redirect non-admins to / after verifyAdmin()`);
    // Any MFA routing must come after the non-admin redirect
    for (const [label, idx] of [["setup", setupRedirectIdx], ["verify", verifyRedirectIdx]] as const) {
      if (idx !== -1) {
        assert(idx > redirectHomeIdx, `${f} performs ${label} routing before the non-admin redirect`);
      }
    }
  }
  console.log("✓ verifyAdmin() runs first; non-admins never reach MFA routing\n");

  // ── 5. admin-console layout gate ordering ────────────────────────────────
  console.log("[5] admin-console layout gate: denied→/ , enroll→setup, verify→verify...");
  const layout = readSrc("app/admin-console/layout.tsx");
  const deniedIdx = layout.indexOf('redirect("/")');
  const enrollIdx = layout.indexOf('redirect("/admin-mfa/setup")');
  const verifyIdx2 = layout.indexOf('redirect("/admin-mfa/verify")');
  const gateIdx = layout.indexOf("getAdminMfaGateStatus()");
  assert(gateIdx !== -1, "layout must call getAdminMfaGateStatus()");
  assert(deniedIdx !== -1, "layout must redirect denied (non-admin) users to /");
  assert(enrollIdx !== -1, "layout must send unenrolled admins to /admin-mfa/setup");
  assert(verifyIdx2 !== -1, "layout must send enrolled-but-unverified admins to /admin-mfa/verify");
  assert(deniedIdx < enrollIdx && enrollIdx < verifyIdx2, "layout gate order must be denied→/ before MFA redirects");
  console.log("✓ Non-admins → / BEFORE any MFA routing; enrolled → setup; verified-in-session → dashboard\n");

  // ── 6. Proxy protects the new namespace, not the old one ─────────────────
  console.log("[6] Middleware (proxy) route protection...");
  const proxy = readSrc("proxy.ts");
  assert(proxy.includes('"/admin-console(.*)"'), "proxy must protect /admin-console/*");
  assert(proxy.includes('"/admin-mfa(.*)"'), "proxy must protect /admin-mfa/*");
  assert(!proxy.match(/^\s*"\/admin\(\.\*\)",$/m), "proxy must NOT protect bare /admin/* (no route exists → hard 404, no MFA leak)");
  console.log("✓ /admin-console/* + /admin-mfa/* protected; bare /admin intentionally unprotected (404)\n");

  // ── 7. Ancillary admin-path handling ─────────────────────────────────────
  console.log("[7] Ancillary admin-path handling...");
  const trackVisit = readSrc("app/api/admin/track-visit/route.ts");
  assert(trackVisit.includes('"/admin-console/"'), "track-visit must skip /admin-console/* paths");
  assert(trackVisit.includes('"/admin-mfa/"'), "track-visit must skip /admin-mfa/* paths");
  const layoutWrapper = readSrc("components/layout-wrapper.tsx");
  assert(layoutWrapper.includes("'/admin-console'"), "layout-wrapper must exclude /admin-console from the portal shell");
  assert(layoutWrapper.includes("'/admin-mfa'"), "layout-wrapper must exclude /admin-mfa from the portal shell");
  const robots = readSrc("app/robots.ts");
  assert(robots.includes("'/admin-console/'"), "robots.txt must disallow /admin-console/");
  assert(robots.includes("'/admin-mfa/'"), "robots.txt must disallow /admin-mfa/");
  const ga = readSrc("components/google-analytics.tsx");
  assert(ga.includes("'/admin-console'") && ga.includes("'/admin-mfa'"), "Google Analytics must stay disabled on admin routes");
  console.log("✓ tracking, layout shell, robots.txt, and analytics all cover the new namespace\n");

  // ── 8. MFA setup API remains registered + server-side authorized ─────────
  console.log("[8] /api/admin/mfa/setup registered and server-side protected...");
  assert(fs.existsSync(path.join(process.cwd(), "src/app/api/admin/mfa/setup/route.ts")), "src/app/api/admin/mfa/setup/route.ts must exist");
  const setupApi = readSrc("app/api/admin/mfa/setup/route.ts");
  assert(/export\s+async\s+function\s+POST\s*\(/.test(setupApi), "MFA setup route must export POST");
  const authIdx = setupApi.indexOf("await verifyAdmin()");
  // Phase 31 replaced the per-instance `checkRateLimit(req, …)` with the
  // distributed, Redis-backed limiter, so assert the new call shape AND that it
  // is still applied before enrollment begins.
  const rateIdx = Math.max(
    setupApi.indexOf("consumeRateLimit({"),
    setupApi.indexOf("enforceIpRateLimit({"),
  );
  const rateLimitDenied = setupApi.indexOf("rateLimitResponse(");
  const enrollIdx2 = setupApi.indexOf("await beginAdminMfaEnrollment(");
  assert(authIdx !== -1, "MFA setup must verify admin authorization");
  assert(enrollIdx2 !== -1 && enrollIdx2 > authIdx, "MFA setup must authorize BEFORE any enrollment begins");
  assert(rateIdx !== -1, "MFA setup must remain rate-limited");
  assert(rateLimitDenied !== -1, "MFA setup must return 429 when its budget is exhausted");
  assert(rateIdx < enrollIdx2, "MFA setup must consume its rate-limit budget BEFORE enrollment begins");
  assert(setupApi.includes("status: 403"), "MFA setup must reject non-admins with 403");
  console.log("✓ POST handler exists; verifyAdmin() + rate limit run before enrollment; non-admins get 403\n");

  // ── 9. Cross-admin MFA session binding stays intact ──────────────────────
  console.log("[9] MFA session/identity binding checks remain in place...");
  const adminAuth = readSrc("lib/admin-auth.ts");
  assert(adminAuth.includes("mfaResult.session.userId !== admin.id"), "requireAdminWithMfa must reject MFA sessions belonging to another admin");
  assert(adminAuth.includes('reason: "session_mismatch"'), "verifyAdminPageAccess must reject mismatched MFA sessions");
  const gate = readSrc("lib/admin-auth.ts");
  assert(gate.includes("mfaResult.session.userId !== admin.id"), "getAdminMfaGateStatus must reject mismatched MFA sessions");
  const adminMfa = readSrc("lib/admin-mfa.ts");
  assert(adminMfa.includes("revokeAllAdminMfaSessions"), "revocation helper must exist (logout/demotion)");
  console.log("✓ Elevation sessions are bound to the admin identity (no cross-admin reuse)\n");

  console.log("\n✅ ALL ADMIN CONSOLE ROUTING TESTS PASSED\n");
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
