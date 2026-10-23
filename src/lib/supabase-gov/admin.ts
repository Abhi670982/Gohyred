import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseServiceRoleKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || 'placeholder_key';

if (!process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || !process.env.GOV_SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('Missing NEXT_PUBLIC_GOV_SUPABASE_URL or GOV_SUPABASE_SERVICE_ROLE_KEY in .env');
}

/**
 * Admin Supabase Client for Government Jobs.
 * Uses the SERVICE ROLE KEY. NEVER expose this to the client-side.
 */
export const govAdminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});
