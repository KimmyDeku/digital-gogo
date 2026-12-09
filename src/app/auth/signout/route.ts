import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { LOCAL_MODE, SESSION_COOKIE } from "@/lib/local/mode";

export async function POST(req: Request) {
  const supabase = await supabaseServer();
  await supabase.auth.signOut().catch(() => {});
  const res = NextResponse.redirect(new URL("/login?signed_out=1", req.url), { status: 303 });
  res.cookies.delete("gogo-demo");
  if (LOCAL_MODE) res.cookies.delete(SESSION_COOKIE);
  return res;
}
