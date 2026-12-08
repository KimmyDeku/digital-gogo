import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dueAutomations, processReminders } from "@/lib/server/reminders";
import { runAgent } from "@/lib/agent/run";
import { notify } from "@/lib/server/log";
import { nextRun } from "@/lib/dates";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Scheduled job (Vercel Cron or any scheduler): reminders and scheduled routines for all users. */
export async function GET(req: Request) {
  const secret = env.cronSecret();
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const admin = supabaseAdmin(); if (!admin) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set" }, { status: 500 });
  const emails = new Map<string, string | null>();
  const emailOf = async (id: string) => { if (!emails.has(id)) { const { data } = await admin.auth.admin.getUserById(id); emails.set(id, data.user?.email ?? null); } return emails.get(id)!; };

  const reminders = await processReminders(admin, { emailOf });
  let ran = 0;
  for (const a of (await dueAutomations(admin)).slice(0, 10)) {
    const { data: p } = await admin.from("user_preferences").select("timezone").eq("user_id", a.user_id).single();
    // Claim the run by moving next_run_at forward first.
    const { data: claimed } = await admin.from("automations").update({ last_run_at: new Date().toISOString(), due_noted_at: new Date().toISOString(), next_run_at: nextRun(a, p?.timezone || "UTC", Date.now() + 60_000) })
      .eq("id", a.id).eq("next_run_at", a.next_run_at!).select("id");
    if (!claimed?.length) continue;
    const text = `Run my saved routine “${a.name}”.\n\nInstructions: ${a.instructions}\n\nPermission: ${a.permission === "draft_only" ? "only prepare drafts" : "ask me before anything consequential"}. I'm not watching right now, so prepare everything and leave anything consequential for my approval.`;
    try {
      const r = await runAgent({ db: admin, userId: a.user_id, email: await emailOf(a.user_id), conversationId: null, projectId: null, text, attachments: [], images: [], trigger: "automation", signal: AbortSignal.timeout(240_000), emit: () => {} });
      await notify(admin, a.user_id, "scheduled", { title: `Your routine “${a.name}” ran`, body: "Open it to see what Gogo prepared", link: `/chat/${r.conversationId}` }, await emailOf(a.user_id));
      ran++;
    } catch (e) { console.error("routine failed", a.id, e); }
  }
  await admin.from("oauth_states").delete().lt("created_at", new Date(Date.now() - 3600_000).toISOString());
  return NextResponse.json({ reminders, routines: ran });
}
