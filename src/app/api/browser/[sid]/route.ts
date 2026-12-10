import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { closeSession, sessionView } from "@/lib/browser/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Live view of a browser session: status, current action, step log and the latest screenshot (only if newer than ?since). */
export async function GET(req: Request, { params }: { params: Promise<{ sid: string }> }) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { sid } = await params; const since = Number(new URL(req.url).searchParams.get("since")) || 0;
  const v = sessionView(sid, auth.user.id, since);
  if (!v) return NextResponse.json({ alive: false, ended: true }, { status: 404 });
  return NextResponse.json(v, { headers: { "Cache-Control": "no-store" } });
}
export async function DELETE(_req: Request, { params }: { params: Promise<{ sid: string }> }) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { sid } = await params; await closeSession(sid, auth.user.id);
  return NextResponse.json({ ok: true });
}
