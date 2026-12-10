import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { dueAutomations, processReminders } from "@/lib/server/reminders";
import { notify } from "@/lib/server/log";

export const runtime = "nodejs";

/** Called by the open app every minute: delivers this user's due reminders and flags due routines.
 *  The scheduled /api/cron job does the same for everyone when the app is closed. */
export async function POST() {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const sent = await processReminders(supabase, { userId: user.id, emailOf: async () => user.email ?? null });
  for (const a of await dueAutomations(supabase, user.id)) {
    await supabase.from("automations").update({ due_noted_at: new Date().toISOString() }).eq("id", a.id);
    await notify(supabase, user.id, "scheduled", { title: `“${a.name}” is ready to run`, body: "Open Tasks to run it", link: "/tasks" }, user.email);
  }
  return NextResponse.json({ sent });
}
