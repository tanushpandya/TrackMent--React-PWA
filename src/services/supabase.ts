import { createClient } from '@supabase/supabase-js';
import { ENV } from '../config/env';

// Re-export upload limits/constants for existing imports; prefer src/config/constants.ts in new code.
export {
  PROOFS_BUCKET,
  REPORTS_BUCKET,
  MAX_FILE_SIZE_BYTES,
  MAX_REPORT_FILE_SIZE_BYTES,
} from '../config/constants';

export const SUPABASE_URL = ENV.supabaseUrl || 'https://cqpjehsbpjeqomwlshob.supabase.co';
export const SUPABASE_ANON_KEY =
  ENV.supabaseAnonKey || 'sb_publishable_YLdlqjzPnNeJrUN4K6AvIw_b1nhe5MX';

/**
 * STRICT AUTH-ONLY CLIENT (Gate B8):
 * Used exclusively for Supabase GoTrue authentication:
 *   signInWithOAuth, setSession, getSession, refreshSession,
 *   onAuthStateChange, updateUser, and signOut.
 * Do NOT call .from(), .rpc(), .storage, .functions, or .channel() on this client.
 */
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
});
