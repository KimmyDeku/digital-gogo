import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, bad } from "@/lib/server/http";
import { disconnect } from "@/lib/integrations/oauth";
import { logActivity } from "@/lib/server/log";
import { SERVICES } from "@/lib/services";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const p = z.object({ service: z.string() }).safeParse(await req.json().catch(() => null));
  if (!p.success || !SERVICES[p.data.service]) return bad("Unknown service");
  try { await disconnect(auth.user.id, p.data.service); }
  catch (e) { return bad((e as Error).message, 500); }
  await logActivity(auth.supabase, auth.user.id, { kind: "connection", title: `Disconnected ${SERVICES[p.data.service].name}`, status: "completed", category: "Connections", outcome: "Access removed" });
  return NextResponse.json({ ok: true });
}
