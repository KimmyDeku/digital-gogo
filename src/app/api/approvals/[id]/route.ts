import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, bad } from "@/lib/server/http";
import { decide } from "@/lib/server/approvals";
import type { Approval } from "@/lib/types";

export const runtime = "nodejs";
const Body = z.object({ decision: z.enum(["approve", "reject"]) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { supabase, user } = auth; const { id } = await params;
  const p = Body.safeParse(await req.json().catch(() => null)); if (!p.success) return bad("Invalid request");
  const { data: a } = await supabase.from("approvals").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!a) return bad("Approval not found", 404);
  if (a.state !== "awaiting") return bad("This was already decided", 409);
  const { data: svcs } = await supabase.from("connected_services").select("service,status").eq("user_id", user.id);
  const connected = new Set((svcs || []).filter((s) => s.status === "connected").map((s) => s.service as string));
  return NextResponse.json(await decide(supabase, user.id, a as Approval, p.data.decision, connected));
}
