/**
 * security.ts — barrel for the authentication/authorization request helpers.
 *
 * The implementations live under `src/lib/security/*` so that all security
 * primitives (email normalization, disposable screening, distributed rate
 * limiting, CAPTCHA verification, origin checks, step-up, security events,
 * identity) are colocated and independently testable. This barrel keeps every
 * existing `@/lib/security` import working and gives route handlers a single
 * import surface.
 */

export { requireAuthUser, verifyOwnership, safeErrorResponse } from "./security/require-auth";
export { requireRecentAuth, checkRecentAuth } from "./security/step-up";
export { assertTrustedOrigin } from "./security/origin";
export { normalizeEmail, canonicalEmailOrNull, maskEmailForLog } from "./security/email";
export { recordSecurityEvent, SecurityEventType } from "./security/security-events";
