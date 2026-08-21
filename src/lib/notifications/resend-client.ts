import { Resend } from "resend";

const RESEND_API_KEY = process.env.RESEND_API_KEY;

let resendInstance: Resend | null = null;

/**
 * Get or create the Resend client singleton.
 * Server-side only — never exposes the API key to the client.
 */
export function getResendClient(): Resend | null {
  if (resendInstance) return resendInstance;

  if (!RESEND_API_KEY) {
    console.warn(
      "[Resend] RESEND_API_KEY environment variable is not set. Email notifications will be skipped."
    );
    return null;
  }

  resendInstance = new Resend(RESEND_API_KEY);
  return resendInstance;
}

export const RESEND_FROM_EMAIL = "GoHyred <noreply@gohyred.com>";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://gohyred.com";
