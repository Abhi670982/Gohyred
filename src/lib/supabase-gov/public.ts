import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseAnonKey = process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || 'placeholder_key';

if (!process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || !process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY) {
  console.warn('Missing NEXT_PUBLIC_GOV_SUPABASE_URL or NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY in .env');
}

/**
 * Public Supabase Client for Government Jobs.
 * Uses the anonymous key. Safe for client-side and public server components.
 */
export const govPublicClient = createClient(supabaseUrl, supabaseAnonKey);
