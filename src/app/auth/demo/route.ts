import { NextResponse } from "next/server";
import { DEMO_COOKIE } from "@/lib/demo";

/** Demo only: enters the app with sample data and no account. Set DEMO_MODE=off to disable. */
export async function POST(req: Request) {
  const url = new URL(req.url);
  if (process.env.DEMO_MODE === "off") { const u = new URL("/login", url.origin); u.searchParams.set("error", "Demo mode is switched off."); return NextResponse.redirect(u, 303); }
  const res = NextResponse.redirect(new URL("/home", url.origin), 303);
  res.cookies.set(DEMO_COOKIE, "1", { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 });
  return res;
}
