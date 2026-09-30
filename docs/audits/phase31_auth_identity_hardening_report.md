# Phase 31 — Authentication, Identity, Authorization & Abuse-Prevention Hardening

**Project:** GoHyred (JobFusion)
**Worktree:** `.wt-abhishek-secondary` (branch `Abhishek-secondary`, synced to `origin/main` @ `c108b6e`)
**Date:** 30 September 2026
**Scope:** the authentication, identity, authorization, abuse-prevention and security-audit systems identified by the forensic audit
**Status:** implementation complete; not committed, not pushed

---

## 1. Executive summary

The forensic audit found one **critical account-takeover chain** and a set of high-severity gaps that shared a single root cause: **identity data that Clerk owns was being mirrored into PostgreSQL and then treated as authoritative by the application**, while the abuse controls lived in browser JavaScript.

The chain was:

1. `PUT /api/profile` and `PUT /api/users` accepted a client-supplied `email` and wrote it to `users.email` with no verification step.
2. Admin authorization matched the allowlist against that stored `users.email` value.
3. An attacker set `email` to an allowlisted admin address, then signed in normally.

The control that closes it is not a blocklist — it is a **single, verified identity model**: the database mirror is written only from a verified Clerk claim, canonicalized and unique, and email changes require a proof-of-control round trip through the identity provider.

Alongside that, every abuse control that previously existed only in the browser (lockout, resend cooldown, CAPTCHA placeholder) now has a server-side implementation with a durable budget, and every sensitive action is recorded in a security-event trail with a metadata filter that refuses to store credentials.

| Outcome | Count |
| :--- | :--- |
| Critical findings closed | 1 (the escalation chain) |
| High findings closed | 8 |
| Medium findings closed | 6 |
| New server-side controls | 12 modules + 7 API routes |
| New test assertions | 161 (Phase 31 suite) |

---

## 2. Critical finding: the account-takeover chain

### 2.1 What was wrong

`src/app/api/profile/route.ts` and `src/app/api/users/route.ts` treated `email` as an ordinary user-editable field:

```ts
// before — any authenticated user could rewrite the identity that
// admin authorization matched against
if (body.email !== undefined) userUpdateFields.email = body.email;
```

Admin authorization in `src/lib/admin-auth.ts` matched the allowlist against that same column, so control of the column was control of the privilege.

### 2.2 What replaced it

`email` is now **server-managed**. The only two writers are:

- `syncUserFromIdentity()` (`src/lib/security/identity.ts`) — writes the mirror from a **verified** Clerk email claim, canonicalized;
- `commitEmailMirror()` — writes the mirror only after the identity provider has confirmed the new address.

Every handler that receives a body from a client routes the field through `inspectClientEmailMutation()`, which returns an explicit, tested rejection:

```ts
const emailMutation = inspectClientEmailMutation(body);
if (emailMutation.present) {
  return NextResponse.json(
    { success: false, error: emailMutation.message, code: "EMAIL_CHANGE_NOT_ALLOWED" },
    { status: 400 },
  );
}
```

A legitimate change goes through `/api/security/email-change/*`:

| Step | Route | What it does |
| :--- | :--- | :--- |
| 1 | `POST /api/security/email-change/request` | step-up auth → validate + canonicalize → disposable screening → collision check → add the address to Clerk as **unverified, non-primary** |
| 2 | Clerk's own verification | the client proves control of the address |
| 3 | `POST /api/security/email-change/commit` | re-reads the claim, requires **verified** status, then commits the mirror |
| — | `POST /api/security/email-change/cancel` | removes the unverified address (never a verified one, never the primary) |

`replaceUserEmailAddress` is deliberately **not** used: it creates addresses already verified, which would let a user assert an address they have not proven they own.

---

## 3. Identity model

### 3.1 Verified-email requirement

Every authorization decision that depends on identity now requires a **verified** Clerk email claim. An unverified identity produces no user object, so it cannot reach a route that uses `requireAuthUser()`.

### 3.2 Canonical uniqueness

`lower(btrim(email))` is materialized in a new `users.emailNormalized` column with a unique index (`users_emailNormalized_key`). Case and whitespace variants can no longer hold two rows for one mailbox.

### 3.3 Suspension is terminal

A suspended row is refused by `requireAuthUser()` (403 `ACCOUNT_SUSPENDED`) and by admin verification. No authentication path, cache refresh or role change can revive it; only the explicit `reinstateUser()` helper can, and that path is audited.

### 3.4 Authorization freshness

The resolved identity is cached for `AUTHZ_CACHE_TTL_SECONDS` (default 300) and the cache is invalidated on suspension, reinstatement, role change, email change and account deletion (`invalidateAuthzCache`). A revoked privilege therefore cannot outlive the cache window, and the common paths do not even wait for it.

### 3.5 Migration and preflight

`prisma/migrations/20260930120000_harden_identity_and_security_events/migration.sql` adds `emailNormalized`, `emailVerifiedAt`, `suspendedAt`, `suspendedReason`, backfills `lower(btrim("email"))`, and **fails loudly** on a collision rather than silently choosing a winner.

Run the preflight first:

```bash
npx tsx --env-file=.env scripts/security/preflight-email-normalization.ts
# 0 = clean, 1 = collisions (lists them), 2 = database/query failure
```

---

## 4. Abuse prevention — moved out of the browser

Each control below previously existed only in client JavaScript, where clearing site data reset it. Each now has a server-side implementation.

| Control | Before | After | Module / route |
| :--- | :--- | :--- | :--- |
| Sign-in brute force | `localStorage` counter, 8 tries, 3-minute timer, per browser | Redis fixed-window budget per **account** and per **trusted client IP**; blocks recorded as events | `security/rate-limit.ts`, `POST /api/security/auth-throttle` |
| Account creation | client cooldown only | per-IP / per-email / per-domain velocity, disposable-domain screening, risk-based CAPTCHA | `POST /api/security/signup-gate` |
| Security email dispatch (verification resend, sign-in code, password reset) | client timers | per-recipient and per-source budgets, plus a code-attempt budget | `POST /api/security/email-dispatch-gate` |
| CAPTCHA | a `<div id="clerk-captcha" />` that nothing verified | Cloudflare Turnstile, server-verified: success + action + hostname + single-use burn | `security/captcha.ts` |
| Password reset response | provider error text surfaced to the user (an enumeration oracle) | one uniform message for every outcome | `app/auth/forgot-password/page.tsx` |
| Disposable email | none | curated local list (authoritative, offline) + optional cached provider that can only add blocks | `security/disposable-domains.ts` |
| CSRF | CORS headers only (which do not stop a request, only reading its response) | `Origin`/`Referer` enforced on every state-changing `/api/*` call, with explicit machine-endpoint exemptions | `security/origin.ts` |
| IP identity for limits | first hop of `x-forwarded-for`, read in five places | one resolver; `x-forwarded-for` used only when `TRUSTED_PROXY_HOPS > 0` | `security/client-ip.ts` |
| Destructive actions | session presence only | step-up via Clerk's `factorVerificationAge`, **failing closed** | `security/step-up.ts` |
| Password strength | "8 characters" in the UI, Clerk's own policy server-side | one shared policy: 12–128 chars, compact blocklist, sequence/repetition rejection | `security/password-policy.ts` |

### 4.1 Rate limiting

`src/lib/rate-limit.ts` is now a **façade** over the distributed limiter, so every existing call site inherits the hardened behaviour and no second, divergent limiter can exist. The legacy call sites were updated for the now-async signature.

The limiter is Redis-backed with a single atomic Lua round trip, keyed on hashed identifiers (raw emails and IPs are never used as datastore keys). When Redis is unavailable it degrades to a process-local window and marks the response `X-RateLimit-Degraded: memory` — it **fails closed, not open**.

### 4.2 Trusted client IP

The audit's finding that "rotating a header yields a new bucket" is closed: with the default `TRUSTED_PROXY_HOPS=0`, an untrusted `x-forwarded-for` yields `unknown`, and all such callers share one conservative bucket. Edge-set headers (`x-vercel-forwarded-for`, `cf-connecting-ip`, `true-client-ip`) are trusted; an operator-configured header is honoured but `x-forwarded-for` can never be nominated as it.

> Bug found and fixed during implementation: the hop index was `length - 1 - hops`, which read the **spoofable prefix** whenever exactly one proxy is trusted. Corrected to `length - hops` (the standard `trust proxy = N` semantic) and covered by a test.

---

## 5. Authorization and MFA

- **Allowlist matching requires a verified email.** A Clerk user whose primary address is unverified gets nothing.
- **Existing admins are preserved.** An authorized, active admin keeps access across the change.
- **Provisioned admins are audited.** Creation and every role change emit a security event.
- **A privileged row is never re-pointed.** If the allowlisted address already belongs to a different identity, provisioning refuses instead of reassigning.
- **MFA setup and verification** now use the distributed limiter; failed MFA verification is recorded as `admin_mfa_failure` (previously only an in-memory counter, so neither durable nor investigable); the trusted client IP replaces the hand-rolled header parsing; elevation sessions still store only a SHA-256 hash of the token.
- **Helpers added:** `grantAdminRole`, `revokeAdminRole`, `suspendUser`, `reinstateUser` — each audited, each invalidating the authorization cache.

---

## 6. Security event trail

New `SecurityEvent` model and indexes, written by `src/lib/security/security-events.ts`.

Properties that matter:

- **Never breaks a request.** Every failure path is caught; persistence is best-effort by design.
- **Never stores a secret.** `sanitizeSecurityEventMetadata()` strips any key containing `secret`/`token` plus an explicit denylist (`password`, `clerkSecret`, `mfaSecret`, …), caps key count and value length. Exported so the behaviour is directly testable.
- **No write amplification.** High-volume types are de-duplicated in a bounded process-local window; retention pruning is available via `POST /api/admin/security/prune`.
- **No raw PII as a key.** Emails and IPs are stored as SHA-256 hashes with the trusted IP available separately for investigation.
- **Abuse signals** are queryable via `getAbuseSignals()`; the admin capability report is at `GET /api/admin/security/capabilities`.

---

## 7. Residual risks (documented, not hidden)

1. **A determined attacker can call Clerk directly and skip the pre-auth gates.** The authoritative control for credential verification must also be enabled in the Clerk dashboard (Attack protection → rate limiting / bot protection). The GoHyred gates bound the abuse envelope; they do not replace provider-side protection.
2. **The CAPTCHA is inert until configured.** With `TURNSTILE_SECRET_KEY`/`TURNSTILE_SITE_KEY` absent, nothing is verified. The application never *claims* a challenge passed — `describeCaptchaCapability()` reports `enforcement: "disabled"` and the admin capability endpoint surfaces it.
3. **The rate limiter degrades to per-instance without Redis.** Enforcement still holds, but budgets are per instance. Redis is the expected production configuration.
4. **Identity mirroring is best-effort by Clerk's own webhook model.** The read path re-verifies the claim, so a missed webhook degrades freshness, not correctness.
5. **Email-sending and Turnstile verification are outbound network calls** and are therefore wrapped in timeouts and treated as "not verified" on failure (fail closed, not open).

---

## 8. Validation

| Check | Command | Result |
| :--- | :--- | :--- |
| Types | `npx tsc --noEmit` | clean |
| Lint | `npx eslint` on all touched paths | 0 errors (6 pre-existing unused-symbol warnings, all present at `HEAD`) |
| Prisma schema | `npx prisma validate` | valid (client regenerated) |
| Phase 31 suite | `npx tsx --env-file=.env tests/integration/security-phase31-hardening.test.ts` | **161/161 assertions pass** |
| Existing security suites | `security-phase1`, `admin-mfa-security`, `admin-mfa-flow`, `admin-console-routing` | all pass |
| Production build | `npm run build` | compiles successfully (80/80 static pages) |

### Pre-existing failures (unrelated to this phase)

Two suites fail on `origin/main` and are untouched by this work — neither test file nor the files they read were modified:

- `tests/integration/startup-crawler-discovery.test.ts` — discovery company-name normalizer expects `test ai labs`, produces `test ai`.
- `tests/integration/services-page.test.ts` — "Our Work" empty-state copy assertion.

Both are in the startup-crawler / services-marketing surface, read no auth or identity module, and should be triaged separately.

---

## 9. Deployment checklist

Ordered; items 1–3 are prerequisites for the controls to be active at all.

1. **Run the preflight**, resolve any collisions, then apply the migration:
   ```bash
   npx tsx --env-file=.env scripts/security/preflight-email-normalization.ts
   npx prisma migrate deploy
   ```
   The migration intentionally **fails** on a normalized-email collision. Deduplicate deliberately — the choice of which row survives is an identity decision, not a migration detail.
2. **Set the CAPTCHA keys** (`TURNSTILE_SECRET_KEY`, `TURNSTILE_SITE_KEY`) and enable the surfaces you need (`TURNSTILE_REQUIRE_SIGNUP`, `TURNSTILE_REQUIRE_LOGIN`, `TURNSTILE_REQUIRE_PASSWORD_RESET`). Until then no challenge is verified.
3. **Set `TRUSTED_ORIGINS`** (and/or `NEXT_PUBLIC_APP_URL`) to the real public origins. Without a configured origin the CSRF check fails closed and browser mutations break loudly rather than silently.
4. **Set `TRUSTED_PROXY_HOPS`** to the real number of proxies in front of the app. `0` (the default) means "trust no `x-forwarded-for`", which is safe but pools unknown callers into one bucket.
5. **Confirm Redis is reachable** and that the security-event table exists; check `GET /api/admin/security/capabilities` for a truthful capability report.
6. **Enable Clerk attack protection** (see §7.1) — this is the provider-side control the GoHyred gates cannot substitute for.
7. Confirm every existing admin's Clerk email is **verified**; an unverified admin address is intentionally refused until it is verified.

---

## 10. Module index

| Path | Responsibility |
| :--- | :--- |
| `src/lib/security/email.ts` | canonicalization, SHA-256 identifier hashing, masking, rate-limit keys |
| `src/lib/security/client-ip.ts` | the single trusted client-IP resolver |
| `src/lib/security/policy.ts` | every rate-limit rule, environment-configurable |
| `src/lib/security/rate-limit.ts` | Redis fixed-window limiter, local fallback, 429 responses, blocked events |
| `src/lib/security/captcha.ts` | Turnstile verification with action/hostname binding and replay burn |
| `src/lib/security/origin.ts` | state-changing `/api/*` origin enforcement + machine-endpoint exemptions |
| `src/lib/security/step-up.ts` | recent-authentication requirement via `factorVerificationAge` |
| `src/lib/security/password-policy.ts` | the single password policy |
| `src/lib/security/disposable-domains.ts` | disposable-domain screening (local list + optional provider) |
| `src/lib/security/security-events.ts` | durable best-effort security trail, metadata filtering, pruning, abuse signals |
| `src/lib/security/identity.ts` | verified provisioning, canonical uniqueness, safe linking, mirror writes, mutation inspection |
| `src/lib/security/require-auth.ts` | the route guard (`requireAuthUser`, `verifyOwnership`, `safeErrorResponse`) |
| `src/lib/security/client-gates.ts` | browser transport for the server gates (decides nothing) |
| `src/lib/security.ts` | compatibility barrel for existing `@/lib/security` imports |
| `src/lib/rate-limit.ts` | compatibility façade over the distributed limiter |
| `src/components/security/turnstile-challenge.tsx` | the challenge widget (token transport only) |
| `src/app/api/security/*` | signup gate, auth throttle, email-dispatch gate, auth events, email-change flow |
| `src/app/api/admin/security/*` | capability report, retention prune |
| `scripts/security/preflight-email-normalization.ts` | normalized-email collision preflight |
