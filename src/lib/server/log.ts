import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActivityStatus } from "@/lib/types";
import { env } from "@/lib/env";

export interface ActivityInput {
  kind: string; title: string; status: ActivityStatus; category?: string; outcome?: string;
  conversation_id?: string | null; task_id?: string | null; project_id?: string | null; approval_id?: string | null;
}
export async function logActivity(db: SupabaseClient, userId: string, a: ActivityInput) {
  const { error } = await db.from("activity_logs").insert({ user_id: userId, category: "General", outcome: "", ...a, title: a.title.slice(0, 300) });
  if (error) console.error("activity log failed", error.message);
}

type NotifyKind = "reminders" | "approvals" | "scheduled" | "general";
/** In-app notification, plus email when the user turned it on and Resend is configured. */
export async function notify(db: SupabaseClient, userId: string, kind: NotifyKind, n: { title: string; body?: string; link?: string }, email?: string | null) {
  const { data: p } = await db.from("user_preferences").select("*").eq("user_id", userId).maybeSingle();
  if (p && kind !== "general" && p[`notify_${kind}`] === false) return;
  if (!p || p.notify_in_app) await db.from("notifications").insert({ user_id: userId, title: n.title.slice(0, 200), body: n.body || "", link: n.link || null });
  if (p?.notify_email && email && env.resendKey() && env.emailFrom()) {
    await sendEmailNotification(email, n.title, `${n.body || ""}\n\nOpen Digital Gogo: ${env.appUrl()}${n.link || "/chat"}`).catch((e) => console.error("email notify failed", e));
  }
}
export async function sendEmailNotification(to: string, subject: string, text: string) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${env.resendKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.emailFrom(), to, subject, text }), signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}
