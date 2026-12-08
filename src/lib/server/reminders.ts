import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Automation, Task } from "@/lib/types";
import { fmtFull, rel } from "@/lib/dates";
import { logActivity, notify } from "./log";

/** Sends due task reminders. With a user id it only touches that user's tasks. */
export async function processReminders(db: SupabaseClient, opts: { userId?: string; emailOf?: (id: string) => Promise<string | null> } = {}) {
  let q = db.from("tasks").select("*").eq("status", "open").is("reminded_at", null).not("remind_before_minutes", "is", null).not("due_at", "is", null)
    .lte("due_at", new Date(Date.now() + 30 * 864e5).toISOString()).limit(500);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  const { data } = await q; let sent = 0;
  const prefsCache = new Map<string, { timezone: string; date_format: "day-first" | "month-first" }>();
  for (const t of (data || []) as Task[]) {
    const at = Date.parse(t.due_at!) - (t.remind_before_minutes || 0) * 60_000;
    if (Date.now() < at || Date.now() - at > 3 * 864e5) continue;
    // Claim it first so overlapping runs can't double-notify.
    const { data: claimed } = await db.from("tasks").update({ reminded_at: new Date().toISOString() }).eq("id", t.id).is("reminded_at", null).select("id");
    if (!claimed?.length) continue;
    if (!prefsCache.has(t.user_id)) { const { data: p } = await db.from("user_preferences").select("timezone,date_format").eq("user_id", t.user_id).single(); prefsCache.set(t.user_id, p || { timezone: "UTC", date_format: "day-first" }); }
    const p = prefsCache.get(t.user_id)!; const f = { timezone: p.timezone, dateFormat: p.date_format };
    await notify(db, t.user_id, "reminders", { title: "Reminder: " + t.title.slice(0, 80), body: `Due ${rel(t.due_at, f)} (${fmtFull(t.due_at, f)})`, link: "/tasks" }, opts.emailOf ? await opts.emailOf(t.user_id) : null);
    await logActivity(db, t.user_id, { kind: "reminder", title: "Reminder sent: " + t.title, status: "completed", category: t.category, task_id: t.id, outcome: "Reminder delivered" });
    sent++;
  }
  return sent;
}

/** Active routines that are due and haven't been flagged yet. */
export async function dueAutomations(db: SupabaseClient, userId?: string) {
  let q = db.from("automations").select("*").eq("active", true).eq("confirmed", true).eq("trigger", "schedule").lte("next_run_at", new Date().toISOString()).limit(100);
  if (userId) q = q.eq("user_id", userId);
  const { data } = await q;
  return ((data || []) as Automation[]).filter((a) => !a.due_noted_at || Date.parse(a.due_noted_at) < Date.parse(a.next_run_at!));
}
