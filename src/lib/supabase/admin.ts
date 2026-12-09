import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { LOCAL_MODE } from "@/lib/local/mode";
import { localClient } from "@/lib/local/server-client";

let admin: SupabaseClient | null = null;

/** Service-role client. Bypasses RLS: use only for token storage, cron jobs and account deletion,
 *  and always scope queries to an explicit user_id. */
export function supabaseAdmin(): SupabaseClient | null {
  if (LOCAL_MODE) return localClient(null, { admin: true });
  if (!env.serviceRole() || !env.supabaseUrl()) return null;
  if (!admin) admin = createClient(env.supabaseUrl(), env.serviceRole(), { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}
