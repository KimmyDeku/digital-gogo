import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const supabase = await supabaseServer();
  await supabase.auth.signOut().catch(() => {});
  const res = NextResponse.redirect(new URL("/login?signed_out=1", req.url), { status: 303 });
  res.cookies.delete("gogo-demo");
  return res;
}
