"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LOCAL_MODE } from "@/lib/local/mode";
import { localBrowserClient } from "@/lib/local/browser-client";

let client: SupabaseClient | null = null;

export function supabaseBrowser(): SupabaseClient {
  if (!client) {
    client = LOCAL_MODE ? localBrowserClient() : createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "http://localhost:54321", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "demo");
  }
  return client;
}
