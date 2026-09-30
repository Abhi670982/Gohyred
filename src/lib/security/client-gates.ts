/**
 * client-gates.ts — browser-side transport for the server security gates.
 *
 * IMPORTANT: nothing in this file is a security control. It is a thin, typed
 * caller for `/api/security/*`, whose verdicts are computed server-side
 * (trusted IP, Redis budgets, CAPTCHA verification). The browser cannot decide
 * anything; it can only ask and then respect the answer.
 *
 * It replaces the previous client-only controls:
 *   - `localStorage` lockout counters on sign-in (trivially reset, per browser)
 *   - client-side resend cooldowns for security email
 *   - a CAPTCHA placeholder div that was never verified anywhere
 */

export type AuthSecurityConfig = {
  captchaConfigured: boolean;
  siteKey: string | null;
  requiresCaptcha: {
    signup: boolean;
    login: boolean;
    passwordReset: boolean;
  };
};

const CONFIG_URL = "/api/security/auth-throttle";

let cachedConfig: AuthSecurityConfig | null = null;

async function postJson<T>(url: string, body: unknown): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as T;
  } catch {
    // A gate that cannot be reached must not be silently treated as "allowed",
    // nor crash the form. Callers decide; the safe default is to fail closed on
    // the throttles and report a generic error.
    return null;
  }
}

/** Public challenge configuration (site key only — no secrets). */
export async function getAuthSecurityConfig(force = false): Promise<AuthSecurityConfig | null> {
  if (cachedConfig && !force) return cachedConfig;
  try {
    const res = await fetch(CONFIG_URL, { method: "GET", cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as AuthSecurityConfig;
    cachedConfig = data;
    return data;
  } catch {
    return null;
  }
}

export type GateVerdict = {
  allowed: boolean;
  requiresCaptcha: boolean;
  retryAfter?: number;
  /** True when the gate could not be reached at all. */
  unreachable?: boolean;
};

export type SignInGateResult = GateVerdict & { captchaConfigured?: boolean };

/**
 * Ask the server whether a sign-in attempt may proceed for this account/source.
 * `captchaToken` is only relevant once `requiresCaptcha` is true.
 */
export async function requestSignInPermit(
  email: string,
  captchaToken?: string,
): Promise<SignInGateResult> {
  const data = await postJson<SignInGateResult & { captchaConfigured?: boolean }>(
    "/api/security/auth-throttle",
    { email, captchaToken },
  );
  if (!data) {
    return { allowed: false, requiresCaptcha: false, unreachable: true };
  }
  return data;
}

/** Report a failed sign-in so the durable trail and risk counters see it. */
export async function reportSignInFailure(email: string): Promise<void> {
  await postJson("/api/security/auth-throttle", { email, intent: "failure_report" });
}

export type SignupGateResult = GateVerdict & {
  captchaConfigured?: boolean;
  code?: string;
  error?: string;
};

/** Ask the server whether account creation may proceed for this address. */
export async function requestSignupPermit(
  email: string,
  captchaToken?: string,
): Promise<SignupGateResult> {
  const data = await postJson<SignupGateResult>("/api/security/signup-gate", {
    email,
    captchaToken,
  });
  if (!data) {
    return {
      allowed: false,
      requiresCaptcha: false,
      unreachable: true,
      error: "Unable to create an account right now. Please try again later.",
    };
  }
  return data;
}

export type DispatchKind = "verification" | "signin_code" | "password_reset" | "code_attempt";

export type DispatchGateResult = {
  allowed: boolean;
  message: string;
  retryAfter?: number;
};

/**
 * Gate a security-email dispatch (verification resend, sign-in code resend,
 * password reset, verification-code submission). The message is deliberately
 * uniform so the UI cannot become an account-existence oracle.
 */
export async function requestEmailDispatchPermit(
  kind: DispatchKind,
  email: string,
  captchaToken?: string,
): Promise<DispatchGateResult> {
  const data = await postJson<DispatchGateResult>("/api/security/email-dispatch-gate", {
    kind,
    email,
    captchaToken,
  });
  if (!data) {
    return {
      allowed: false,
      message: "Unable to process the request right now. Please try again later.",
    };
  }
  return data;
}

/** Fire-and-forget report of an authentication outcome. Never throws. */
export async function reportAuthEvent(
  event:
    | "LOGIN_SUCCESS"
    | "LOGIN_FAILURE"
    | "SIGNUP_SUCCESS"
    | "SIGNUP_BLOCKED"
    | "VERIFICATION_COMPLETED"
    | "PASSWORD_RESET_COMPLETED"
    | "PASSWORD_CHANGED"
    | "LOGOUT",
  email?: string,
  reason?: string,
): Promise<void> {
  await postJson("/api/security/auth-event", { event, email, reason });
}
