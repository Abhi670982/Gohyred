import { Resend } from "resend";

const RESEND_API_KEY = process.env.RESEND_API_KEY;

let resendInstance: Resend | null = null;

/**
 * Get or create the Resend client singleton.
 * Server-side only — never exposes the API key to the client.
 */
export function getResendClient(): Resend | null {
  if (resendInstance) {
    console.log("[WELCOME DEBUG] Resend client: already initialized (singleton)");
    return resendInstance;
  }

  const keyPresent = !!RESEND_API_KEY;
  const keyLength = RESEND_API_KEY ? RESEND_API_KEY.length : 0;
  console.log(`[WELCOME DEBUG] Resend client init: keyPresent=${keyPresent}, keyLength=${keyLength}`);

  if (!RESEND_API_KEY) {
    console.error(
      "[WELCOME ERROR] RESEND_API_KEY environment variable is not set. Email notifications will be skipped."
    );
    return null;
  }

  resendInstance = new Resend(RESEND_API_KEY);
  console.log("[WELCOME DEBUG] Resend client: initialized successfully");
  return resendInstance;
}

export const RESEND_FROM_EMAIL = "GoHyred <noreply@gohyred.com>";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://gohyred.com";
