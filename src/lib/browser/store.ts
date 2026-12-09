import "server-only";
// Database helpers shared by the browser tools and the approval resume flow.
import type { SupabaseClient } from "@supabase/supabase-js";
import { trunc } from "@/lib/dates";

/** A click held for approval. Stored on browser_sessions.pending_action. */
export interface PendingClick { kind: "click"; target: string; label: string; url: string }

export interface SessionRow {
  id: string; user_id: string; status: string; control: string; provider: string | null; provider_session_id: string | null;
  goal: string; workflow: string; current_url: string | null; live_view_url: string | null; conversation_id: string | null;
  pending_approval_id: string | null; pending_action: PendingClick | null;
}

/** Origin + path only: query strings and fragments can carry tokens, so they are never stored. */
export const redact = (u: string) => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return ""; } };
export const hostOf = (u: string) => { try { return new URL(u).hostname; } catch { return "the site"; } };

export async function recordStep(db: SupabaseClient, userId: string, sessionId: string,
  a: { action: string; target?: string; detail?: string; status?: "completed" | "blocked" | "failed" }) {
  const { data: last, error: e1 } = await db.from("browser_steps").select("position").eq("session_id", sessionId).order("position", { ascending: false }).limit(1);
  if (e1) throw new Error(e1.message);
  const { error } = await db.from("browser_steps").insert({
    user_id: userId, session_id: sessionId, position: ((last as { position: number }[] | null)?.[0]?.position ?? 0) + 1, action: a.action,
    target: a.target ? trunc(a.target, 300) : null, detail: a.detail ? trunc(a.detail, 500) : null, status: a.status || "completed",
  });
  if (error) throw new Error(error.message);
}
