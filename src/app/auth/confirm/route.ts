import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";
import { safeReturn } from "@/lib/server/http";

/** Email confirmation / recovery links that use token_hash (custom Supabase email templates). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token_hash = url.searchParams.get("token_hash"); const type = url.searchParams.get("type") as EmailOtpType | null;
  const next = safeReturn(url.searchParams.get("next"), type === "recovery" ? "/reset-password" : "/home");
  if (token_hash && type) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash });
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL("/login?error=" + encodeURIComponent("That link is invalid or has expired."), url.origin));
}
