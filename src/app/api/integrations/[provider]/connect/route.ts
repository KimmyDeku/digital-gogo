import { NextResponse } from "next/server";
import { requireUser, safeReturn } from "@/lib/server/http";
import { providerProblem, startAuth, type Provider } from "@/lib/integrations/oauth";
import { SERVICES } from "@/lib/services";
import { env } from "@/lib/env";

export const runtime = "nodejs";

/** Starts a real OAuth sign-in. When credentials are missing, returns to the app with a clear reason. */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { provider } = await params; const url = new URL(req.url);
  const back = safeReturn(url.searchParams.get("return"));
  const fail = (msg: string) => { const u = new URL(back, env.appUrl()); u.searchParams.set("connect_error", msg); return NextResponse.redirect(u); };
  if (provider !== "google" && provider !== "microsoft") return fail("Unknown provider");
  const services = (url.searchParams.get("services") || "").split(",").filter((s) => SERVICES[s]?.provider === provider);
  if (!services.length) return fail("Nothing to connect");
  const problem = providerProblem(provider as Provider);
  if (problem) return fail(`not_configured:${provider}:${problem}`);
  try { return NextResponse.redirect(await startAuth(provider as Provider, auth.user.id, services, back)); }
  catch (e) { return fail((e as Error).message); }
}
