"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useGogo } from "@/components/app/store";
import { Check, Empty, Pill } from "@/components/ui/bits";
import { Icon } from "@/components/ui/icons";
import { useConfirm } from "@/components/ui/Modal";
import { AutomationModal, TaskModal } from "@/components/app/modals";
import { DAY, fmtFull, nextRun, recurrenceText, rel, scheduleText, startOfDayIn } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { completeTask } from "./shared";

export function TaskRow({ t }: { t: Task }) {
  const g = useGogo(); const done = t.status === "done"; const over = !done && t.due_at && Date.parse(t.due_at) < Date.now();
  return (
    <li><Check done={done} onClick={() => done ? g.update("tasks", t.id, { status: "open", completed_at: null }) : completeTask(g, t.id)} />
      <div className="t"><b style={done ? { textDecoration: "line-through", color: "var(--ink-3)" } : undefined}>{t.title}</b>
        <small>{over && <span style={{ color: "var(--terra)" }}>Overdue · </span>}{t.due_at ? fmtFull(t.due_at, g.fmt) : "No date"} · {t.category}{t.recurrence !== "none" ? " · " + recurrenceText(t) : ""}{t.remind_before_minutes != null ? " · reminder" : ""}</small></div>
      <span className={`prio ${t.priority}`} title={`${t.priority} priority`} />
      <button className="icon-btn" onClick={() => g.openModal(<TaskModal task={t} />)} aria-label={`Edit ${t.title}`}><Icon name="edit" /></button></li>
  );
}

export function TasksView() {
  const g = useGogo(); const router = useRouter(); const confirm = useConfirm();
  const [tab, setTab] = useState<"tasks" | "autos">("tasks"); const [f, setF] = useState("open");
  const sod = startOfDayIn(g.prefs.timezone); const due = (t: Task) => (t.due_at ? Date.parse(t.due_at) : 9e15);
  let tasks = g.tasks.slice();
  if (f === "open") tasks = tasks.filter((t) => t.status !== "done");
  if (f === "today") tasks = tasks.filter((t) => t.status !== "done" && t.due_at && due(t) < sod + DAY);
  if (f === "upcoming") tasks = tasks.filter((t) => t.status !== "done" && t.due_at && due(t) >= sod + DAY);
  if (f === "recurring") tasks = tasks.filter((t) => t.recurrence !== "none");
  if (f === "done") tasks = tasks.filter((t) => t.status === "done").sort((a, b) => Date.parse(b.completed_at || b.updated_at) - Date.parse(a.completed_at || a.updated_at));
  else tasks.sort((a, b) => due(a) - due(b));
  const autos = g.automations.slice().sort((a, b) => (a.next_run_at ? Date.parse(a.next_run_at) : 9e15) - (b.next_run_at ? Date.parse(b.next_run_at) : 9e15));
  return (
    <div className="view">
      <div className="page-h"><div><h1>Tasks & routines</h1><p>Reminders arrive in the app and, if you turn it on, by email.</p></div>
        {tab === "tasks" ? <button className="btn primary" onClick={() => g.openModal(<TaskModal />)}><Icon name="plus" /> New task</button> : <button className="btn primary" onClick={() => g.openModal(<AutomationModal />)}><Icon name="plus" /> New routine</button>}</div>
      <div className="tabs"><button className={tab === "tasks" ? "on" : ""} onClick={() => setTab("tasks")}>Tasks</button><button className={tab === "autos" ? "on" : ""} onClick={() => setTab("autos")}>Routines</button></div>
      {tab === "tasks" ? <>
        <div className="filters">{[["open", "Open"], ["today", "Today"], ["upcoming", "Upcoming"], ["recurring", "Repeating"], ["done", "Done"]].map(([k, l]) => <button key={k} className="chip" style={f === k ? { borderColor: "var(--green)", color: "var(--ink)", fontWeight: 600 } : undefined} onClick={() => setF(k)}>{l}</button>)}</div>
        <div className="card">{tasks.length ? <ul className="plist">{tasks.map((t) => <TaskRow key={t.id} t={t} />)}</ul> : <div className="empty-mini">{f === "done" ? "Nothing completed yet." : "Nothing here. Add a task, or tell Gogo something like “Remind me to pay my insurance next Friday”."}</div>}</div>
      </> : <>
        <p className="muted" style={{ marginTop: 0 }}>Saved routines Gogo carries out on a schedule. Each one stays off until you turn it on.</p>
        {autos.length ? <div className="grid">{autos.map((a) => (
          <div className="card" key={a.id}>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}><div style={{ flex: 1 }}><h3 style={{ fontSize: 19 }}>{a.name}</h3><div className="small muted">{scheduleText(a)} · {a.permission === "draft_only" ? "Only prepares drafts" : "Asks before anything consequential"}</div></div>{a.active ? <Pill s="scheduled" /> : <span className="pill">Off</span>}</div>
            {a.description && <p style={{ margin: "10px 0 0" }}>{a.description}</p>}
            {a.required_inputs?.length > 0 && <div className="small muted" style={{ marginTop: 6 }}>Needs: {a.required_inputs.join(", ")}</div>}
            <div className="small faint" style={{ marginTop: 8 }}>{a.active && a.trigger === "schedule" && a.next_run_at ? "Next run " + fmtFull(a.next_run_at, g.fmt) : "Not scheduled"}{a.last_run_at ? " · last ran " + rel(a.last_run_at, g.fmt) : ""}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
              {a.active ? <button className="btn sm" onClick={async () => { await g.update("automations", a.id, { active: false }); await g.log({ kind: "automation", title: "Routine paused: " + a.name, status: "completed", outcome: "Paused" }); }}>Pause</button>
                : <button className="btn sm primary" onClick={async () => { const nr = nextRun(a, g.prefs.timezone); await g.update("automations", a.id, { active: true, confirmed: true, next_run_at: nr, due_noted_at: null }); await g.log({ kind: "automation", title: "Routine turned on: " + a.name, status: "scheduled", outcome: "Next run " + fmtFull(nr, g.fmt) }); g.toast("Routine is on"); }}>Turn on</button>}
              <button className="btn sm" onClick={() => { g.send({ convId: null, text: "", automationId: a.id }); router.push("/chat"); }}>Run now</button>
              <button className="btn sm" onClick={() => g.openModal(<AutomationModal auto={a} />)}><Icon name="edit" /> Edit</button>
              <button className="btn sm ghost" onClick={() => confirm("Delete this routine?", `“${a.name}” won’t run again.`, "Delete routine", () => g.remove("automations", a.id))}>Delete</button>
            </div>
          </div>))}</div>
          : <Empty title="No routines yet" body="Save something you repeat — a weekly plan, a monthly expense review — and Gogo will run it on schedule." action={<button className="btn primary" onClick={() => g.openModal(<AutomationModal />)}><Icon name="plus" /> New routine</button>} />}
      </>}
    </div>
  );
}
