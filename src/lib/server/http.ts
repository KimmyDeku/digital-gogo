import "server-only";
import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";

export const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

/** Authenticated route helper: returns the user-scoped client and user, or a 401 response. */
export async function requireUser() {
  const { supabase, user } = await getUser();
  if (!user) return { error: bad("Not signed in", 401) } as const;
  return { supabase, user } as const;
}
/** Only allow same-site relative redirects. */
export function safeReturn(v: string | null | undefined, fallback = "/settings") {
  return v && /^\/(?!\/)[\w\-/?=&%.#]*$/.test(v) ? v : fallback;
}
