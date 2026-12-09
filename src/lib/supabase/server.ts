import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { LOCAL_MODE } from "@/lib/local/mode";
import { localClient, localUserId } from "@/lib/local/server-client";

/** Supabase client acting as the signed-in user. All queries are subject to Row Level Security. */
export async function supabaseServer(): Promise<SupabaseClient> {
  if (LOCAL_MODE) return localClient(await localUserId());
  const store = await cookies();
  return createServerClient(env.supabaseUrl(), env.supabaseAnon(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try { list.forEach(({ name, value, options }) => store.set(name, value, options)); }
        catch { /* called from a Server Component; the proxy refreshes the session */ }
      },
    },
  });
}

/** Returns the authenticated user (verified with Supabase Auth) or null. */
export async function getUser(): Promise<{ supabase: SupabaseClient; user: User | null }> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user ?? null };
}
