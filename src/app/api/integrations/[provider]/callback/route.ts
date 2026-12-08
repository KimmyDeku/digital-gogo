import { NextResponse } from "next/server";
import { finishAuth, type Provider } from "@/lib/integrations/oauth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/server/log";
import { SERVICES } from "@/lib/services";
import { env } from "@/lib/env";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params; const url = new URL(req.url);
  const to = (path: string, k: string, v: string) => { const u = new URL(path, env.appUrl()); u.searchParams.set(k, v); return NextResponse.redirect(u); };
  if (provider !== "google" && provider !== "microsoft") return to("/settings", "connect_error", "Unknown provider");
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  if (url.searchParams.get("error") || !code || !state) return to("/settings", "connect_error", url.searchParams.get("error_description") || "The sign-in was cancelled.");
  try {
    const r = await finishAuth(provider as Provider, code, state);
    const admin = supabaseAdmin()!;
    for (const s of r.connected) await logActivity(admin, r.userId, { kind: "connection", title: `Connected ${SERVICES[s].name}`, status: "confirmed", category: "Connections", outcome: r.email ? `Signed in as ${r.email}` : "Connected" });
    if (r.missing.length) return to(r.returnTo, "connect_error", `Permission wasn't granted for ${r.missing.map((s) => SERVICES[s].name).join(", ")}. Try again and allow access.`);
    return to(r.returnTo, "connected", r.connected.join(","));
  } catch (e) { return to("/settings", "connect_error", (e as Error).message); }
}
