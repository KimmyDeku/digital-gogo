import { NextResponse } from "next/server";
import { LOCAL_MODE, SESSION_COOKIE } from "@/lib/local/mode";
import { localUserId } from "@/lib/local/server-client";
import { makeSession, signIn, signUp, updateAuthUser } from "@/lib/local/store";

export const runtime = "nodejs";

/** Local mode only: email + password accounts stored on this machine, with a signed session cookie. */
export async function POST(req: Request) {
  if (!LOCAL_MODE) return NextResponse.json({ error: "Not available" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { action?: string; email?: string; password?: string; full_name?: string };
  const secure = new URL(req.url).protocol === "https:";
  const withSession = (user: { id: string }) => {
    const s = makeSession(user.id);
    const res = NextResponse.json({ data: { user, session: { user } }, error: null });
    res.cookies.set(SESSION_COOKIE, s.value, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: s.maxAge });
    return res;
  };
  try {
    if (b.action === "signup") return withSession(signUp(String(b.email || ""), String(b.password || ""), String(b.full_name || "")));
    if (b.action === "signin") return withSession(signIn(String(b.email || ""), String(b.password || "")));
    if (b.action === "signout") { const res = NextResponse.json({ error: null }); res.cookies.delete(SESSION_COOKIE); return res; }
    if (b.action === "update") {
      const uid = await localUserId(); if (!uid) return NextResponse.json({ data: { user: null, session: null }, error: { message: "Not signed in" } }, { status: 401 });
      const user = updateAuthUser(uid, { email: b.email, password: b.password });
      return NextResponse.json({ data: { user, session: null }, error: null });
    }
    return NextResponse.json({ data: null, error: { message: "Unknown action" } }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ data: { user: null, session: null }, error: { message: (e as Error).message } }, { status: 400 });
  }
}
