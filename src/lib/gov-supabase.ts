/**
 * gov-supabase.ts — Gohyred SkillCheck SECONDARY Supabase access.
 *
 * ISOLATION CONTRACT (do not break):
 *  - This is the ONLY module SkillCheck uses for data access.
 *  - It reads exclusively from GOV_* env vars (secondary Supabase project).
 *  - It MUST NOT import @/lib/prisma (primary DB) and MUST NOT fall back to it.
 *  - GOV_SUPABASE_SERVICE_ROLE_KEY is server-only: never referenced from a
 *    client component, never prefixed NEXT_PUBLIC_.
 *
 * Consumers:
 *  - Server:  import { getGovServiceClient } from "@/lib/gov-supabase";
 *  - Browser: import { getGovAnonClient } from "@/lib/gov-supabase";
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const GOV_URL = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL ?? "";
const GOV_ANON_KEY = process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY ?? "";
const GOV_SERVICE_KEY = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY ?? "";

/** Storage bucket for certificate templates + issued PDFs (secondary Storage). */
export const GOV_CERT_BUCKET = "gohyred-skillcheck-certificates";

let cachedServiceClient: SupabaseClient | null = null;
let cachedAnonClient: SupabaseClient | null = null;

/**
 * Privileged secondary-DB client. SERVER-SIDE ONLY.
 * Throws (fail closed) if credentials are missing rather than silently
 * degrading or falling back to any other database.
 */
export function getGovServiceClient(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error(
      "[gov-supabase] Service-role client must never be used in the browser."
    );
  }
  if (cachedServiceClient) return cachedServiceClient;
  if (!GOV_URL || !GOV_SERVICE_KEY) {
    throw new Error(
      "[gov-supabase] Missing NEXT_PUBLIC_GOV_SUPABASE_URL or GOV_SUPABASE_SERVICE_ROLE_KEY."
    );
  }
  cachedServiceClient = createClient(GOV_URL, GOV_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedServiceClient;
}

/**
 * Anon-key client. Safe for browser/server use; respects RLS.
 * Used only where privileged access is unnecessary.
 */
export function getGovAnonClient(): SupabaseClient {
  if (cachedAnonClient) return cachedAnonClient;
  if (!GOV_URL || !GOV_ANON_KEY) {
    throw new Error(
      "[gov-supabase] Missing NEXT_PUBLIC_GOV_SUPABASE_URL or NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY."
    );
  }
  cachedAnonClient = createClient(GOV_URL, GOV_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedAnonClient;
}
