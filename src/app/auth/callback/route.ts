import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { safeReturn } from "@/lib/server/http";

/** OAuth and email-link (PKCE) sign-in: exchanges the code for a session cookie. */
export async function GET(req: Request) {
  const url = new URL(req.url); const code = url.searchParams.get("code");
  const next = safeReturn(url.searchParams.get("next"), "/chat");
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  const err = new URL("/login", url.origin);
  err.searchParams.set("error", url.searchParams.get("error_description") || "That link is invalid or has expired. Sign in, or request a new link.");
  return NextResponse.redirect(err);
}
