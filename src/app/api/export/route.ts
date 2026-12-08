import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";

export const runtime = "nodejs";
const TABLES = ["profiles", "user_preferences", "memories", "projects", "project_files", "conversations", "messages", "tasks", "automations", "approvals", "activity_logs", "notifications", "connected_services"];

export async function GET() {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const out: Record<string, unknown> = { exported_at: new Date().toISOString(), email: auth.user.email };
  for (const t of TABLES) {
    const col = t === "profiles" ? "id" : "user_id";
    const { data } = await auth.supabase.from(t).select("*").eq(col, auth.user.id);
    out[t] = data || [];
  }
  return new NextResponse(JSON.stringify(out, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="digital-gogo-export-${new Date().toISOString().slice(0, 10)}.json"` } });
}
