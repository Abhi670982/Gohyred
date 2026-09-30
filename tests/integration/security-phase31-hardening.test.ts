/**
 * Phase 31 — authentication / identity / abuse-prevention hardening tests.
 *
 * These are unit and policy tests over the pure surfaces introduced by the
 * security audit. They are deliberately dependency-free (no database, no
 * network, no Clerk) so they run in CI and cannot be satisfied by a mock:
 *
 *   1. Canonical email normalization and identifier hashing
 *   2. Trusted client-IP resolution (spoofing resistance)
 *   3. Password policy
 *   4. Origin / CSRF enforcement incl. machine-endpoint exemptions
 *   5. Step-up (recent authentication) evaluation
 *   6. Rate-limit policy resolution and fixed-window behaviour
 *   7. Security-event metadata filtering (secret rejection) and write-safety
 *   8. Disposable-domain screening
 *   9. Client email-mutation rejection (the privilege-escalation fix)
 *  10. Route-level contracts: profile/users refuse client email writes
 */

import {
  canonicalEmailOrNull,
  emailDomainOf,
  emailRateLimitKey,
  hashIdentifier,
  ipRateLimitKey,
  maskEmailForLog,
  maskIpForLog,
  normalizeEmail,
  subjectRateLimitKey,
  MAX_EMAIL_LENGTH,
} from "@/lib/security/email";
import {
  getTrustedClientIp,
  getUntrustedForwardedFor,
  UNKNOWN_IP,
} from "@/lib/security/client-ip";
import {
  MIN_PASSWORD_LENGTH,
  validatePasswordPolicy,
} from "@/lib/security/password-policy";
import { evaluateOrigin, isMachineEndpoint, trustedOrigins } from "@/lib/security/origin";
import { evaluateRecentAuth, DEFAULT_RECENT_AUTH_MINUTES } from "@/lib/security/step-up";
import { RATE_LIMIT_RULES, resolveRule } from "@/lib/security/policy";
import {
  consumeRateLimit,
  rateLimitResponse,
} from "@/lib/security/rate-limit";
import {
  sanitizeSecurityEventMetadata,
  securityEventRetentionDays,
  SecurityEventType,
} from "@/lib/security/security-events";
import { isDisposableDomain, isDisposableEmail } from "@/lib/security/disposable-domains";
import { inspectClientEmailMutation } from "@/lib/security/identity";

let passed = 0;
const failures: string[] = [];

function assert(condition: boolean, message: string) {
  if (condition) {
    passed += 1;
  } else {
    failures.push(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string) {
  assert(actual === expected, `${message} (expected ${String(expected)}, got ${String(actual)})`);
}

function withEnv(vars: Record<string, string | undefined>, run: () => void) {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function req(headers: Record<string, string>): { headers: Headers } {
  return { headers: new Headers(headers) };
}

// ── 1. Canonical email normalization ──────────────────────────────────────────
function testEmailNormalization() {
  console.log("\n[1/10] Canonical email normalization and identifier hashing...");

  assertEqual(canonicalEmailOrNull("User@Example.COM"), "user@example.com", "canonical form");
  assertEqual(canonicalEmailOrNull("a@EXAMPLE.com"), "a@example.com", "domain lowercased");
  assertEqual(canonicalEmailOrNull("user@example.com"), "user@example.com", "already canonical");
  assertEqual(canonicalEmailOrNull("  User@Example.COM "), null, "surrounding whitespace is refused, not silently trimmed");
  assertEqual(canonicalEmailOrNull(""), null, "empty rejected");
  assertEqual(canonicalEmailOrNull(null), null, "null rejected");
  assertEqual(canonicalEmailOrNull("not-an-email"), null, "missing @ rejected");
  assertEqual(canonicalEmailOrNull("two@@example.com"), null, "double @ rejected");
  assertEqual(canonicalEmailOrNull("no-domain@"), null, "missing domain rejected");
  assertEqual(canonicalEmailOrNull("@example.com"), null, "missing local part rejected");
  assertEqual(canonicalEmailOrNull("user@"), null, "bare @ rejected");
  assertEqual(canonicalEmailOrNull("user name@example.com"), null, "space in address rejected");
  assertEqual(canonicalEmailOrNull(`a@${"b".repeat(300)}.com`), null, "absurdly long domain rejected");
  assertEqual(
    canonicalEmailOrNull(`a@${"b".repeat(MAX_EMAIL_LENGTH)}.com`),
    null,
    "over-length address rejected",
  );

  const validation = normalizeEmail("Bad@Example.com");
  assert(validation.ok, "normalizeEmail accepts a valid address");
  if (validation.ok) {
    assertEqual(validation.email, "bad@example.com", "normalizeEmail canonicalizes");
  }
  const tooLong = normalizeEmail(`a@${"b".repeat(300)}.com`);
  assert(!tooLong.ok, "normalizeEmail rejects an over-length address");

  assertEqual(emailDomainOf("User@Sub.Example.COM"), "sub.example.com", "domain extraction");

  // Hashing must be stable, one-way, and never reveal the input.
  const h1 = hashIdentifier("user@example.com");
  const h2 = hashIdentifier("user@example.com");
  assertEqual(h1, h2, "hash is stable for the same input");
  assert(h1 !== "user@example.com", "hash does not echo the plaintext");
  assert(h1.length === 64 && /^[0-9a-f]+$/.test(h1), "hash is lowercase hex sha256");

  assertEqual(emailRateLimitKey("User@Example.com"), emailRateLimitKey("user@example.com"),
    "email rate-limit key is canonical, so case cannot fork the budget");
  assert(
    emailRateLimitKey("a@b.com") !== emailRateLimitKey("c@d.com"),
    "distinct addresses get distinct keys",
  );
  assert(!emailRateLimitKey("a@b.com").includes("b.com"), "rate-limit key does not contain the email");

  assertEqual(ipRateLimitKey("1.2.3.4"), ipRateLimitKey("1.2.3.4"), "ip key is stable");
  assert(subjectRateLimitKey("admin-1") !== subjectRateLimitKey("admin-2"), "subject keys differ");

  assertEqual(maskEmailForLog("user@example.com"), "u***@example.com", "email masking hides the local part");
  assertEqual(maskEmailForLog(null), "[none]", "masked null email");
  assert(!maskEmailForLog("user@example.com").includes("user"), "masked email does not leak the full local part");
  assert(!maskEmailForLog("averyveryverylongaddress@example.com").includes("veryveryverylong"),
    "masked long address is truncated");
  assertEqual(maskIpForLog("203.0.113.45"), "203.0.113.0/24", "IP masking reduces to /24");
  assert(!maskIpForLog("203.0.113.45").includes(".45"), "masked IP does not leak the host address");
  assertEqual(maskIpForLog("unknown"), "[unknown]", "unknown IP is labelled, not printed raw");
  assertEqual(maskIpForLog("2001:db8:abcd:1234::1"), "2001:db8::/32", "IPv6 masking keeps the routing prefix only");
}

// ── 2. Trusted client IP ──────────────────────────────────────────────────────
function testClientIp() {
  console.log("\n[2/10] Trusted client-IP resolution (spoofing resistance)...");

  withEnv({ TRUSTED_PROXY_HOPS: "0", TRUSTED_IP_HEADER: undefined }, () => {
    // The pre-audit implementation trusted the first X-Forwarded-For hop, which
    // is client-controlled. A rotated header must NOT produce a new identity.
    for (const spoofed of ["1.1.1.1", "2.2.2.2", "3.3.3.3", "9.9.9.9"]) {
      assertEqual(
        getTrustedClientIp(req({ "x-forwarded-for": spoofed })),
        UNKNOWN_IP,
        "untrusted X-Forwarded-For is not used as an identity by default",
      );
    }
    assertEqual(
      getTrustedClientIp(req({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" })),
      UNKNOWN_IP,
      "an untrusted chain is ignored entirely",
    );
  });

  withEnv({ TRUSTED_PROXY_HOPS: "1" }, () => {
    // One trusted proxy appends the address it saw, so the RIGHT-most entry is
    // the trustworthy one; everything to its left was written by the client and
    // must never become the rate-limit identity.
    assertEqual(
      getTrustedClientIp(req({ "x-forwarded-for": "9.9.9.9, 8.8.8.8" })),
      "8.8.8.8",
      "with one trusted hop the appended entry is the client IP, not the spoofed prefix",
    );
    assertEqual(
      getTrustedClientIp(req({ "x-forwarded-for": "9.9.9.9, 8.8.8.8, 8.8.4.4" })),
      "8.8.4.4",
      "hop count, not list position, decides (one hop reads the right-most entry)",
    );
  });

  withEnv({ TRUSTED_PROXY_HOPS: "2" }, () => {
    assertEqual(
      getTrustedClientIp(req({ "x-forwarded-for": "9.9.9.9, 8.8.8.8, 8.8.4.4" })),
      "8.8.8.8",
      "with two trusted hops the entry appended by the outer proxy is the client IP",
    );
  });

  withEnv({ TRUSTED_PROXY_HOPS: "0" }, () => {
    assertEqual(
      getTrustedClientIp(req({ "x-vercel-forwarded-for": "203.0.113.9" })),
      "203.0.113.9",
      "edge-set header is trusted",
    );
    assertEqual(
      getTrustedClientIp(req({ "cf-connecting-ip": "198.51.100.7" })),
      "198.51.100.7",
      "cloudflare header is trusted",
    );
    assertEqual(
      getTrustedClientIp(req({ "cf-connecting-ip": "not-an-ip" })),
      UNKNOWN_IP,
      "implausible IP values are rejected",
    );
    assertEqual(
      getTrustedClientIp(req({ "cf-connecting-ip": "999.999.999.999" })),
      UNKNOWN_IP,
      "out-of-range octets are rejected",
    );
    assertEqual(getTrustedClientIp(req({})), UNKNOWN_IP, "no headers means unknown, not guessed");
  });

  withEnv({ TRUSTED_IP_HEADER: "x-forwarded-for" }, () => {
    // Explicitly configuring a chainable header must not be honoured.
    assertEqual(
      getTrustedClientIp(req({ "x-forwarded-for": "4.4.4.4" })),
      UNKNOWN_IP,
      "X-Forwarded-For can never be nominated as the trusted header",
    );
  });

  withEnv({ TRUSTED_IP_HEADER: "x-gohyred-client-ip" }, () => {
    assertEqual(
      getTrustedClientIp(req({ "x-gohyred-client-ip": "5.5.5.5" })),
      "5.5.5.5",
      "operator-configured header is honoured",
    );
  });

  assertEqual(
    getUntrustedForwardedFor(req({ "x-forwarded-for": "7.7.7.7, 6.6.6.6" })),
    "7.7.7.7, 6.6.6.6",
    "raw forwarding headers remain available for logging",
  );
}

// ── 3. Password policy ────────────────────────────────────────────────────────
function testPasswordPolicy() {
  console.log("\n[3/10] Password policy...");

  assertEqual(MIN_PASSWORD_LENGTH, 12, "minimum length is 12, not 8");
  assert(validatePasswordPolicy("password").ok === false, "a short common password is rejected");
  assert(validatePasswordPolicy("Password123!").ok === false, "a padded common password is rejected");
  assert(validatePasswordPolicy("PASSWORD1234567!").ok === false, "case and symbol padding is rejected");
  assert(validatePasswordPolicy("Qwerty!2024xyz").ok === false, "keyboard-walk padding is still rejected");
  assert(validatePasswordPolicy("aaaaaaaaaaaaaa").ok === false, "a single repeated character is rejected");
  assert(validatePasswordPolicy("abcdefghijklmnop").ok === false, "a long sequence is rejected");
  assert(validatePasswordPolicy("Sh0rt!A").ok === false, "short password is rejected");
  assert(validatePasswordPolicy("a".repeat(200)).ok === false, "over-long password is rejected");
  assert(validatePasswordPolicy("Xk7!vQ2mLp9zTr").ok === true, "a strong password is accepted");
  assert(validatePasswordPolicy("Xk7!vQ2mLp9zT4").ok === true, "another strong password is accepted");
}

// ── 4. Origin / CSRF ──────────────────────────────────────────────────────────
function testOrigin() {
  console.log("\n[4/10] Origin (CSRF) enforcement...");

  const trusted = ["https://app.gohyred.com"];

  assert(evaluateOrigin({ method: "GET", pathname: "/api/profile", origin: "https://evil.com", referer: null, trusted }).ok,
    "safe methods are unaffected");
  assert(evaluateOrigin({ method: "POST", pathname: "/api/profile", origin: "https://app.gohyred.com", referer: null, trusted }).ok,
    "same-origin mutation is allowed");
  assert(evaluateOrigin({ method: "PUT", pathname: "/api/users", origin: "https://app.gohyred.com/", referer: null, trusted }).ok,
    "trailing slash on the origin still matches");
  assert(evaluateOrigin({ method: "POST", pathname: "/api/profile", origin: "https://app.gohyred.com:443", referer: null, trusted }).ok,
    "default port is normalized away");

  const crossSite = evaluateOrigin({ method: "POST", pathname: "/api/profile", origin: "https://evil.example", referer: null, trusted });
  assert(!crossSite.ok, "cross-site mutation is rejected");
  assertEqual(crossSite.ok === false ? crossSite.reason : "", "untrusted_origin", "rejection reason");

  const sibling = evaluateOrigin({ method: "POST", pathname: "/api/profile", origin: "https://gohyred.com", referer: null, trusted });
  assert(!sibling.ok, "a different host on the same registrable domain is not trusted");

  const noOrigin = evaluateOrigin({ method: "POST", pathname: "/api/profile", origin: null, referer: null, trusted });
  assert(!noOrigin.ok, "a state-changing request with no Origin is rejected");

  const refOnly = evaluateOrigin({ method: "POST", pathname: "/api/profile", origin: null, referer: "https://app.gohyred.com/dashboard", trusted });
  assert(refOnly.ok, "a trusted Referer is accepted when Origin is absent (non-browser legacy)");

  const unconfigured = evaluateOrigin({ method: "POST", pathname: "/api/profile", origin: "https://app.gohyred.com", referer: null, trusted: [] });
  assert(!unconfigured.ok, "with no configured origin the check fails closed");
  assertEqual(unconfigured.ok === false ? unconfigured.reason : "", "no_trusted_origin_configured", "fail-closed reason");

  assert(isMachineEndpoint("/api/webhooks/clerk"), "webhooks are machine endpoints");
  assert(isMachineEndpoint("/api/cron/jobs"), "cron routes are machine endpoints");
  assert(!isMachineEndpoint("/api/profile"), "profile is not a machine endpoint");
  assert(!isMachineEndpoint("/api/admin/users"), "admin routes are not machine endpoints");
  assert(
    evaluateOrigin({ method: "POST", pathname: "/api/webhooks/clerk", origin: null, referer: null, trusted }).ok,
    "signature-authenticated webhooks are exempt from the cookie-origin check",
  );

  withEnv({ TRUSTED_ORIGINS: "https://gohyred.com/,https://www.gohyred.com", NEXT_PUBLIC_APP_URL: "https://app.gohyred.com", NEXT_PUBLIC_SITE_URL: undefined }, () => {
    const list = trustedOrigins();
    assert(list.includes("https://gohyred.com"), "configured origin is normalized (trailing slash removed)");
    assert(list.includes("https://www.gohyred.com"), "multiple TRUSTED_ORIGINS entries are honoured");
    assert(list.includes("https://app.gohyred.com"), "NEXT_PUBLIC_APP_URL is trusted");
  });
}

// ── 5. Step-up authentication ─────────────────────────────────────────────────
function testStepUp() {
  console.log("\n[5/10] Step-up (recent authentication) evaluation...");

  assert(evaluateRecentAuth([0.5, null], 10).ok, "a fresh first factor passes");
  assert(evaluateRecentAuth([10, null], 10).ok, "exactly at the boundary passes");
  const stale = evaluateRecentAuth([45, null], 10);
  assert(!stale.ok, "a stale first factor fails");
  assertEqual(stale.ok === false ? stale.reason : "", "stale", "stale reason");
  assert(evaluateRecentAuth(null, 10).ok === false, "no session claim fails");
  assertEqual(evaluateRecentAuth(null, 10).ok === false ? (evaluateRecentAuth(null, 10) as { reason: string }).reason : "",
    "no_session", "missing claim fails closed");
  assert(evaluateRecentAuth([Number.NaN, null], 10).ok === false, "a non-numeric claim fails closed");
  assert(evaluateRecentAuth([0, 5], DEFAULT_RECENT_AUTH_MINUTES).ok, "a fresh second factor is not penalised");
}

// ── 6. Rate limiting ──────────────────────────────────────────────────────────
async function testRateLimiting() {
  console.log("\n[6/10] Rate-limit policy and distributed limiter...");

  assert(RATE_LIMIT_RULES.authIp.limit > 0, "authIp rule exists with a positive budget");
  assert(RATE_LIMIT_RULES.signupEmail.limit <= RATE_LIMIT_RULES.signupIp.limit,
    "per-email signup budget is tighter than per-IP");
  assert(RATE_LIMIT_RULES.adminMfaVerify.limit > 0, "admin MFA verify rule exists");
  assert(RATE_LIMIT_RULES.adminMfaSetup.limit > 0, "admin MFA setup rule exists");
  assert(RATE_LIMIT_RULES.emailDispatchRecipient.limit > 0, "per-recipient dispatch budget exists");

  const resolved = resolveRule("authIp");
  assertEqual(resolved.limit, RATE_LIMIT_RULES.authIp.limit, "resolveRule returns the configured limit");
  assert(resolved.windowMs > 0, "every rule has a positive window");

  // Budget exhaustion. Redis is not required: the local fallback is the
  // documented degraded path and must still enforce the limit rather than
  // fail open.
  const identifier = `id:${hashIdentifier("phase31-rate-limit-" + Date.now())}`;
  const rule = { limit: 3, windowMs: 60_000, reason: "test" };
  let allowedCount = 0;
  for (let i = 0; i < 5; i += 1) {
    const result = await consumeRateLimit({ bucket: "phase31-test", rule, identifier, req: req({}) });
    if (result.allowed) allowedCount += 1;
  }
  assertEqual(allowedCount, 3, "the budget allows exactly `limit` requests");

  const blocked = await consumeRateLimit({ bucket: "phase31-test", rule, identifier, req: req({}) });
  assert(!blocked.allowed, "requests past the budget are blocked");
  assert(blocked.retryAfterSec > 0, "a blocked response carries a positive retry-after");
  assertEqual(blocked.remaining, 0, "no budget remains when blocked");

  // Distinct identifiers must not share a budget.
  const other = await consumeRateLimit({
    bucket: "phase31-test",
    rule,
    identifier: `id:${hashIdentifier("phase31-other-" + Date.now())}`,
    req: req({}),
  });
  assert(other.allowed, "a different identifier keeps its own budget");

  const response = rateLimitResponse(blocked);
  assertEqual(response.status, 429, "rate limit responses are 429");
  const headers = response.headers;
  assert(headers.get("Retry-After") !== null, "429 carries Retry-After");
  assert(headers.get("X-RateLimit-Limit") !== null, "429 carries the limit header");
  assert(headers.get("X-RateLimit-Remaining") !== null, "429 carries the remaining header");
}

// ── 7. Security events ────────────────────────────────────────────────────────
function testSecurityEvents() {
  console.log("\n[7/10] Security-event metadata filtering and retention...");

  const filtered = sanitizeSecurityEventMetadata({
    reason: "csrf",
    token: "super-secret-value",
    accessToken: "another-secret",
    password: "hunter2",
    secret: "shh",
    mfaSecret: "totp-seed",
    clerkSecret: "sk_live_x",
    attemptToken: "x",
    userTokenCount: 3,
    safe: "ok",
  });
  assert(filtered !== undefined, "a metadata bag with safe keys survives");
  assertEqual(filtered?.reason, "csrf", "non-secret metadata is preserved");
  assertEqual(filtered?.safe, "ok", "non-secret metadata is preserved");
  for (const forbidden of ["token", "accesstoken", "password", "secret", "mfasecret", "clerksecret", "attempttoken"]) {
    assert(!(forbidden in (filtered ?? {})), `secret key "${forbidden}" is stripped from event metadata`);
  }
  assert(!(JSON.stringify(filtered) ?? "").includes("super-secret-value"), "no secret VALUE survives filtering");
  assert(!(JSON.stringify(filtered) ?? "").includes("hunter2"), "no password survives filtering");
  assertEqual(sanitizeSecurityEventMetadata({ token: "x" }), undefined, "an all-secret bag is dropped entirely");
  assertEqual(sanitizeSecurityEventMetadata(undefined), undefined, "undefined metadata stays undefined");

  const long = sanitizeSecurityEventMetadata({ note: "x".repeat(500) });
  assert((long?.note?.length ?? 0) <= 200, "metadata values are length-capped");

  assert(
    Object.keys(sanitizeSecurityEventMetadata(
      Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, i])),
    ) ?? {}).length <= 12,
    "metadata key count is bounded",
  );

  assert(securityEventRetentionDays() > 0, "retention window is positive");

  // The event vocabulary must include the abuse signals the audit required.
  for (const key of [
    "SIGNUP_ATTEMPT",
    "LOGIN_FAILURE",
    "ADMIN_MFA_FAILURE",
    "ADMIN_ELEVATION_GRANTED",
    "DISPOSABLE_EMAIL_BLOCKED",
    "CSRF_REJECTED",
    "RATE_LIMIT_BLOCKED",
    "PASSWORD_RESET_BLOCKED",
    "ACCOUNT_SUSPENDED",
    "ACCOUNT_DELETED",
  ] as const) {
    assert(key in SecurityEventType, `event vocabulary includes ${key}`);
  }
}

// ── 8. Disposable domains ─────────────────────────────────────────────────────
function testDisposableDomains() {
  console.log("\n[8/10] Disposable-domain screening...");

  assert(isDisposableDomain("mailinator.com"), "a known disposable domain is blocked");
  assert(isDisposableEmail("someone@mailinator.com"), "a disposable address is blocked");
  assert(!isDisposableDomain("mailinator.com.evil.test"), "suffix look-alikes are not blocked");
  assert(isDisposableDomain("sub.mailinator.com"), "a subdomain of a disposable domain is blocked");
  assert(!isDisposableDomain("gmail.com"), "a mainstream provider is not blocked");
  assert(!isDisposableDomain("company.com"), "a normal domain is not blocked");
  assert(!isDisposableDomain(null), "null input is not blocked");
  assert(!isDisposableDomain(""), "empty input is not blocked");
  assert(!isDisposableEmail("user@protonmail.com"), "a legitimate privacy provider is not blocked");
}

// ── 9. Client email-mutation rejection ─────────────────────────────────────────
function testClientEmailMutation() {
  console.log("\n[9/10] Client-supplied email mutation is refused...");

  assert(inspectClientEmailMutation({ fullName: "A" }).present === false, "no email key is fine");
  assert(inspectClientEmailMutation({}).present === false, "empty body is fine");
  assert(inspectClientEmailMutation(null).present === false, "null body is fine");
  assert(inspectClientEmailMutation("string").present === false, "non-object body is fine");
  assert(inspectClientEmailMutation({ email: "a@b.com" }).present === true, "an email key is detected");
  assert(inspectClientEmailMutation({ email: "" }).present === true, "an empty email key is still an attempt");
  assert(inspectClientEmailMutation({ email: null }).present === true, "a null email key is still an attempt");
  assert(inspectClientEmailMutation({ email: "a@b.com" }).message !== null, "a rejection message is provided");
}

// ── 10. Route-level contracts ─────────────────────────────────────────────────
async function testRouteContracts() {
  console.log("\n[10/10] Route contracts (email is server-managed)...");

  // Source-level assertions: the escalation path was a client-supplied `email`
  // being persisted by a profile/users handler. Assert the handlers no longer
  // copy it, without needing a database.
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  for (const relative of ["src/app/api/profile/route.ts", "src/app/api/users/route.ts"]) {
    const file = path.join(process.cwd(), relative);
    const source = await fs.readFile(file, "utf8");
    assert(
      source.includes("inspectClientEmailMutation"),
      `${relative} rejects client-supplied email changes`,
    );
    assert(
      !/userUpdateFields\.email\s*=/.test(source) && !/updateData\.email\s*=/.test(source),
      `${relative} never assigns a client-supplied email to the user record`,
    );
  }

  // The sign-in page must not decide lockout from browser state.
  const signIn = await fs.readFile(
    path.join(process.cwd(), "src/app/sign-in/[[...sign-in]]/page.tsx"),
    "utf8",
  );
  assert(!signIn.includes("jf_lockout_until"), "no client-controlled lockout timestamp remains");
  assert(!signIn.includes("jf_failed_login_attempts"), "no client-controlled failure counter remains");
  assert(signIn.includes("/api/security/auth-throttle"), "sign-in consults the server-side throttle");

  const signUp = await fs.readFile(
    path.join(process.cwd(), "src/app/sign-up/[[...sign-up]]/page.tsx"),
    "utf8",
  );
  assert(signUp.includes("/api/security/signup-gate") || signUp.includes("requestSignupPermit"),
    "sign-up consults the server-side signup gate");
  assert(!signUp.includes('id="clerk-captcha"'), "the unverified Clerk captcha placeholder is gone");
  assert(signUp.includes("TurnstileChallenge"), "sign-up renders the server-verified challenge");

  const forgot = await fs.readFile(
    path.join(process.cwd(), "src/app/auth/forgot-password/page.tsx"),
    "utf8",
  );
  assert(forgot.includes("requestEmailDispatchPermit"), "password reset consults the dispatch gate");
  assert(forgot.includes("validatePasswordPolicy"), "password reset enforces the shared password policy");
  assert(!forgot.includes("createErr.message"), "password reset never surfaces a provider message that would enumerate accounts");
}

async function run() {
  console.log("=== Phase 31 Auth / Identity / Abuse-Prevention Hardening Tests ===");

  testEmailNormalization();
  testClientIp();
  testPasswordPolicy();
  testOrigin();
  testStepUp();
  await testRateLimiting();
  testSecurityEvents();
  testDisposableDomains();
  testClientEmailMutation();
  await testRouteContracts();

  if (failures.length > 0) {
    console.error(`\n❌ ${failures.length} assertion(s) failed:`);
    for (const failure of failures) console.error(`   - ${failure}`);
    throw new Error(`Phase 31 hardening tests failed: ${failures.length} assertion(s)`);
  }
  console.log(`\n✅ ALL PHASE 31 HARDENING TESTS PASSED (${passed} assertions)`);
}

void run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
