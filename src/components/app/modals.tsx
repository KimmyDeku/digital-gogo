"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useGogo } from "./store";
import { Modal } from "@/components/ui/Modal";
import { Icon, Mark } from "@/components/ui/icons";
import { CATEGORIES, COUNTRIES, CURRENCIES, TIMEZONES, type Automation, type Project, type Task } from "@/lib/types";
import { DOW, fmtFull, nextRun, parseLocal, toLocalInput } from "@/lib/dates";
import { SERVICES } from "@/lib/services";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export function TaskModal({ task, projectId }: { task?: Task; projectId?: string | null }) {
  const g = useGogo(); const tz = g.prefs.timezone; const t = task;
  const [rec, setRec] = useState(t?.recurrence || "none");
  return (
    <Modal title={t ? "Edit task" : "New task"} submit={t ? "Save changes" : "Add task"} onSubmit={async (fd) => {
      const title = str(fd, "title"); if (!title) return false;
      const due = parseLocal(str(fd, "due"), tz);
      const recurrence = (due ? str(fd, "recurrence") : "none") as Task["recurrence"];
      const row: Partial<Task> = {
        title, description: str(fd, "description"), due_at: due, priority: str(fd, "priority") as Task["priority"], category: str(fd, "category"),
        recurrence, recurrence_interval: Math.max(1, Number(str(fd, "every")) || 1), recurrence_unit: (str(fd, "unit") || "day") as Task["recurrence_unit"],
        remind_before_minutes: due && str(fd, "remind") !== "" ? Number(str(fd, "remind")) : null, project_id: str(fd, "project") || null,
      };
      if (t) { if (row.due_at !== t.due_at || row.remind_before_minutes !== t.remind_before_minutes) row.reminded_at = null; await g.update("tasks", t.id, row); g.toast("Changes saved"); }
      else {
        const r = await g.insert("tasks", { ...row, source: "You" }); if (!r) return false;
        await g.log({ kind: "task", title: "Task added: " + title, status: "completed", category: row.category, task_id: r.id, outcome: due ? "Due " + fmtFull(due, g.fmt) : "No due date" });
        g.toast("Task added");
      }
    }}>
      <div className="field"><label htmlFor="m-title">Task</label><input className="input" id="m-title" name="title" required maxLength={200} defaultValue={t?.title} /></div>
      <div className="field"><label htmlFor="m-desc">Details</label><textarea className="input" id="m-desc" name="description" defaultValue={t?.description} /></div>
      <div className="two">
        <div className="field"><label htmlFor="m-due">Due</label><input className="input" type="datetime-local" id="m-due" name="due" defaultValue={toLocalInput(t?.due_at, tz)} /></div>
        <div className="field"><label htmlFor="m-rem">Reminder</label><select className="input" id="m-rem" name="remind" defaultValue={t?.remind_before_minutes == null ? (t ? "" : "0") : String(t.remind_before_minutes)}>
          {[["", "No reminder"], ["0", "At due time"], ["15", "15 minutes before"], ["60", "1 hour before"], ["1440", "1 day before"], ["4320", "3 days before"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="m-pri">Priority</label><select className="input" id="m-pri" name="priority" defaultValue={t?.priority || "medium"}>{["low", "medium", "high"].map((v) => <option key={v}>{v}</option>)}</select></div>
        <div className="field"><label htmlFor="m-cat">Category</label><select className="input" id="m-cat" name="category" defaultValue={t?.category || "General"}>{CATEGORIES.map((v) => <option key={v}>{v}</option>)}</select></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="m-rec">Repeats</label><select className="input" id="m-rec" name="recurrence" value={rec} onChange={(e) => setRec(e.target.value as Task["recurrence"])}>
          {[["none", "Doesn’t repeat"], ["daily", "Every day"], ["weekdays", "Every weekday"], ["weekly", "Every week"], ["monthly", "Every month"], ["custom", "Custom…"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select><span className="hint">Repeating tasks need a due date.</span></div>
        <div className="field"><label htmlFor="m-proj">Project</label><select className="input" id="m-proj" name="project" defaultValue={t?.project_id || projectId || ""}><option value="">None</option>{g.projects.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      </div>
      {rec === "custom" && <div className="two">
        <div className="field"><label htmlFor="m-every">Every</label><input className="input" type="number" min={1} max={365} id="m-every" name="every" defaultValue={t?.recurrence_interval || 2} /></div>
        <div className="field"><label htmlFor="m-unit">Unit</label><select className="input" id="m-unit" name="unit" defaultValue={t?.recurrence_unit || "day"}><option value="day">days</option><option value="week">weeks</option><option value="month">months</option></select></div>
      </div>}
    </Modal>
  );
}

export function ProjectModal({ project }: { project?: Project }) {
  const g = useGogo(); const router = useRouter(); const p = project;
  return (
    <Modal title={p ? "Edit project" : "New project"} submit={p ? "Save changes" : "Create project"} onSubmit={async (fd) => {
      const name = str(fd, "name"); if (!name) return false;
      const row = { name, purpose: str(fd, "purpose"), next_step: str(fd, "next") };
      if (p) { await g.update("projects", p.id, row); g.toast("Changes saved"); return; }
      const r = await g.insert("projects", row); if (!r) return false;
      await g.log({ kind: "project", title: "Project created: " + name, status: "completed", category: "Projects", project_id: r.id, outcome: "Workspace ready" });
      router.push(`/projects/${r.id}`);
    }}>
      <div className="field"><label htmlFor="m-pn">Name</label><input className="input" id="m-pn" name="name" required maxLength={120} defaultValue={p?.name} placeholder="e.g. Family trip to Mozambique" /></div>
      <div className="field"><label htmlFor="m-pp">Purpose</label><textarea className="input" id="m-pp" name="purpose" defaultValue={p?.purpose} placeholder="What is this project for?" /></div>
      <div className="field"><label htmlFor="m-ns">Next step</label><input className="input" id="m-ns" name="next" defaultValue={p?.next_step} /></div>
    </Modal>
  );
}

export function AutomationModal({ auto }: { auto?: Automation }) {
  const g = useGogo(); const a = auto;
  return (
    <Modal title={a ? "Edit routine" : "New routine"} submit={a ? "Save changes" : "Save routine"} onSubmit={async (fd) => {
      const name = str(fd, "name"), instructions = str(fd, "instructions"); if (!name || !instructions) return false;
      const on = fd.get("confirm") === "on";
      const sched = { frequency: str(fd, "frequency") as Automation["frequency"], day_of_week: Number(str(fd, "dow")), day_of_month: Math.min(28, Math.max(1, Number(str(fd, "dom")) || 1)), time_of_day: (str(fd, "time") || "08:00").slice(0, 5) };
      const row: Partial<Automation> = {
        name, description: str(fd, "description"), instructions, ...sched, trigger: str(fd, "trigger") as Automation["trigger"],
        required_inputs: str(fd, "inputs").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 8),
        permission: str(fd, "permission") as Automation["permission"], active: on, confirmed: on || !!a?.confirmed, next_run_at: nextRun(sched, g.prefs.timezone), due_noted_at: null,
      };
      if (a) await g.update("automations", a.id, row); else { const r = await g.insert("automations", row); if (!r) return false; }
      await g.log({ kind: "automation", title: (a ? "Routine updated: " : "Routine saved: ") + name, status: on ? "scheduled" : "suggested", outcome: on ? "Next run " + fmtFull(row.next_run_at!, g.fmt) : "Off" });
      g.toast(on ? "Routine is on" : "Routine saved (off)");
    }}>
      <div className="field"><label htmlFor="m-an">Name</label><input className="input" id="m-an" name="name" required maxLength={100} defaultValue={a?.name} placeholder="e.g. Weekly planning" /></div>
      <div className="field"><label htmlFor="m-ad">Description</label><input className="input" id="m-ad" name="description" defaultValue={a?.description} /></div>
      <div className="field"><label htmlFor="m-ai">What Gogo does each time</label><textarea className="input" id="m-ai" name="instructions" required defaultValue={a?.instructions} placeholder="Review my open tasks and bills for the week ahead and suggest a plan." /></div>
      <div className="field"><label htmlFor="m-in">Required inputs</label><input className="input" id="m-in" name="inputs" defaultValue={a?.required_inputs?.join(", ")} placeholder="e.g. budget, destination (comma separated)" /></div>
      <div className="two">
        <div className="field"><label htmlFor="m-tr">Trigger</label><select className="input" id="m-tr" name="trigger" defaultValue={a?.trigger || "schedule"}><option value="schedule">On a schedule</option><option value="manual">Only when I start it</option></select></div>
        <div className="field"><label htmlFor="m-af">How often</label><select className="input" id="m-af" name="frequency" defaultValue={a?.frequency || "weekly"}>{["daily", "weekly", "monthly"].map((v) => <option key={v}>{v}</option>)}</select></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="m-aw">Day of week (weekly)</label><select className="input" id="m-aw" name="dow" defaultValue={a?.day_of_week ?? 1}>{DOW.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
        <div className="field"><label htmlFor="m-am">Day of month (monthly)</label><input className="input" type="number" min={1} max={28} id="m-am" name="dom" defaultValue={a?.day_of_month ?? 1} /></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="m-at">Time</label><input className="input" type="time" id="m-at" name="time" defaultValue={a?.time_of_day || "08:00"} /></div>
        <div className="field"><label htmlFor="m-ap">Permission</label><select className="input" id="m-ap" name="permission" defaultValue={a?.permission || "ask_first"}><option value="ask_first">Ask me before anything consequential</option><option value="draft_only">Only prepare drafts</option></select></div>
      </div>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14 }}><input type="checkbox" name="confirm" defaultChecked={a?.active} style={{ marginTop: 4 }} /><span>Turn this routine on. It will repeat on this schedule until you pause it.</span></label>
    </Modal>
  );
}

export function OnboardingModal() {
  const g = useGogo(); const guess = g.prefs.preferred_name || g.profile.full_name.split(" ")[0] || "";
  return (
    <Modal dismissable={false} title={<div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 6 }}><Mark size={36} /><h2 style={{ margin: 0 }}>Welcome to Digital Gogo</h2></div>}
      footer={<div className="acts"><button className="btn primary">Get started</button></div>}
      onSubmit={async (fd) => { await g.savePrefs({ preferred_name: str(fd, "name"), country: str(fd, "country"), city: str(fd, "city"), currency: str(fd, "currency"), timezone: str(fd, "tz"), onboarded: true }); }}>
      <p className="muted">A few details so Gogo can be useful from the start. You can change these any time in Settings.</p>
      <div className="field"><label htmlFor="o-n">What should Gogo call you?</label><input className="input" id="o-n" name="name" defaultValue={guess} /></div>
      <div className="two">
        <div className="field"><label htmlFor="o-c">Country</label><select className="input" id="o-c" name="country" defaultValue={g.prefs.country}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="field"><label htmlFor="o-city">City</label><input className="input" id="o-city" name="city" defaultValue={g.prefs.city} placeholder="e.g. Bulawayo" /></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="o-cur">Currency</label><select className="input" id="o-cur" name="currency" defaultValue={g.prefs.currency}>{CURRENCIES.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}</select></div>
        <div className="field"><label htmlFor="o-tz">Time zone</label><select className="input" id="o-tz" name="tz" defaultValue={g.prefs.timezone}>{(TIMEZONES.includes(g.prefs.timezone) ? TIMEZONES : [g.prefs.timezone, ...TIMEZONES]).map((z) => <option key={z}>{z}</option>)}</select></div>
      </div>
    </Modal>
  );
}

/** Starts a real OAuth sign-in, or explains exactly what's missing. */
export function ConnectModal({ service, returnTo, onContinueWithout }: { service: string; returnTo: string; onContinueWithout?: () => void }) {
  const g = useGogo(); const s = SERVICES[service];
  const problem = !s.provider ? `No ${s.name} adapter is installed in this version of Digital Gogo yet.` : g.integrations ? g.integrations[s.provider] : null;
  const href = s.provider ? `/api/integrations/${s.provider}/connect?services=${service}&return=${encodeURIComponent(returnTo)}` : null;
  return (
    <Modal title={<div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 8 }}><span className="svc-ico big">{s.icon}</span><h2 style={{ margin: 0 }}>Connect {s.name}</h2></div>}
      footer={<div className="acts">
        <button type="button" className="btn ghost" onClick={g.closeModal}>Cancel</button>
        {onContinueWithout && <button type="button" className="btn" onClick={() => { g.closeModal(); onContinueWithout(); }}>Continue without</button>}
        {href && !problem && <a className="btn primary" href={href}>Continue to {s.provider === "google" ? "Google" : "Microsoft"}</a>}
      </div>}>
      <p className="muted" style={{ marginTop: 0 }}>{s.does}</p>
      <div className="card" style={{ padding: "14px 16px", margin: "12px 0" }}>
        <b style={{ fontSize: 14 }}>Gogo will ask for permission to:</b>
        <ul className="perm">{s.perms.map((p) => <li key={p}><Icon name="check" size={14} />{p}</li>)}</ul>
        <div className="small faint">You can disconnect at any time in Settings. Gogo never sends anything without your approval.</div>
      </div>
      {problem && <div className="note bad">This service can’t be connected on this server yet: {problem.replace(/^not_configured:\w+:/, "")} An administrator can follow the setup steps in the README.</div>}
    </Modal>
  );
}
