"use client";
import Link from "next/link";
import { useGogo } from "@/components/app/store";
import { Pill } from "@/components/ui/bits";
import { rel } from "@/lib/dates";
import type { Activity } from "@/lib/types";

export function ActivityRow({ a }: { a: Activity }) {
  const g = useGogo();
  const href = a.conversation_id && g.conversations.some((c) => c.id === a.conversation_id) ? `/chat/${a.conversation_id}` : a.project_id ? `/projects/${a.project_id}` : a.task_id ? "/tasks" : "/activity";
  return <Link className="rowi" href={href}><div className="grow"><b>{a.title}</b>{a.outcome && <div className="small muted">{a.outcome}</div>}</div><Pill s={a.status} /><span className="when">{rel(a.created_at, g.fmt)}</span></Link>;
}
export async function completeTask(g: ReturnType<typeof useGogo>, id: string) {
  const t = g.tasks.find((x) => x.id === id); if (!t) return;
  const { nextOccurrence, fmtFull } = await import("@/lib/dates");
  if (t.recurrence !== "none" && t.due_at) {
    const nx = nextOccurrence(t.due_at, t.recurrence, t.recurrence_interval, t.recurrence_unit, g.prefs.timezone);
    await g.update("tasks", t.id, { due_at: nx, last_done_at: new Date().toISOString(), reminded_at: null });
    await g.log({ kind: "task", title: `Done: ${t.title}`, status: "completed", category: t.category, task_id: t.id, conversation_id: t.conversation_id, outcome: "Next due " + fmtFull(nx, g.fmt) });
    g.toast("Done. Next one scheduled.");
  } else {
    await g.update("tasks", t.id, { status: "done", completed_at: new Date().toISOString() });
    await g.log({ kind: "task", title: `Done: ${t.title}`, status: "completed", category: t.category, task_id: t.id, conversation_id: t.conversation_id, outcome: "Marked as done" });
    g.toast("Marked as done");
  }
}
