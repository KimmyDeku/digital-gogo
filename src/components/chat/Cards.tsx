"use client";
import { useState } from "react";
import { z } from "zod";
import { useGogo } from "@/components/app/store";
import { Icon } from "@/components/ui/icons";
import { Check, Pill } from "@/components/ui/bits";
import { useConfirm } from "@/components/ui/Modal";
import { AutomationModal, ConnectModal, GoogleG, TaskModal } from "@/components/app/modals";
import { GOOGLE_PERMS, SERVICES } from "@/lib/services";
import { fmtFull, recurrenceText, remindText, rel, scheduleText, nextRun } from "@/lib/dates";
import type { BrowserSession, Ref, RunStep } from "@/lib/types";

// ---------- structured cards from ```gogo blocks, validated before rendering ----------
const S = z.string().max(400);
const CardSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("itinerary"), title: S, days: z.array(z.object({ label: S, items: z.array(z.object({ time: S.optional(), text: S })).max(20) })).max(14) }),
  z.object({ type: z.literal("comparison"), title: S, columns: z.array(S).max(8), rows: z.array(z.array(z.union([S, z.number()]))).max(20), note: S.optional() }),
  z.object({ type: z.literal("checklist"), title: S, items: z.array(S).max(30) }),
  z.object({ type: z.literal("summary"), title: S, points: z.array(S).max(15), note: S.optional() }),
  z.object({ type: z.literal("calendar"), title: S, events: z.array(z.object({ when: S, title: S, note: S.optional() })).max(30) }),
]);
export function RichCard({ raw, convId, projectId }: { raw: unknown; convId: string | null; projectId: string | null }) {
  const g = useGogo(); const [added, setAdded] = useState(false);
  const p = CardSchema.safeParse(raw); if (!p.success) return null;
  const c = p.data;
  const wrap = (kind: string, body: React.ReactNode, foot?: React.ReactNode) => (
    <div className="rc"><div className="rc-h"><div className="grow"><h4>{c.title}</h4><div className="kind">{kind}</div></div></div><div className="rc-b">{body}</div>{foot && <div className="rc-f">{foot}</div>}</div>);
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => g.toast("Copied"), () => g.toast("Couldn't copy."));
  if (c.type === "itinerary") return wrap("Itinerary", c.days.map((d, i) => <div className="day" key={i}><b>{d.label}</b><ul>{d.items.map((it, j) => <li key={j}><span className="tm">{it.time}</span>{it.text}</li>)}</ul></div>),
    <button className="btn sm" onClick={() => copy(c.title + "\n" + c.days.map((d) => d.label + "\n" + d.items.map((i) => `  ${i.time || ""} ${i.text}`).join("\n")).join("\n"))}>Copy itinerary</button>);
  if (c.type === "comparison") return wrap("Comparison", <><div className="tbl-wrap"><table><thead><tr>{c.columns.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{c.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table></div>{c.note && <div className="small muted">{c.note}</div>}</>);
  if (c.type === "checklist") return wrap("Checklist", <ul className="plist">{c.items.map((t, i) => <li key={i}><span className="check" /><div className="t">{t}</div></li>)}</ul>,
    <button className="btn sm primary" disabled={added} onClick={async () => {
      for (const t of c.items.slice(0, 20)) await g.insert("tasks", { title: t.slice(0, 200), conversation_id: convId, project_id: projectId, source: "Gogo" });
      await g.log({ kind: "task", title: `${c.items.length} tasks added from a checklist`, status: "completed", conversation_id: convId, outcome: "Added to your tasks" });
      setAdded(true); g.toast(`${Math.min(20, c.items.length)} tasks added`);
    }}>{added ? "Added to your tasks" : "Add all to my tasks"}</button>);
  if (c.type === "calendar") return wrap("Calendar", <ul className="plist">{c.events.map((e, i) => <li key={i}><div className="t"><b>{e.title}</b><small>{e.when}{e.note ? " · " + e.note : ""}</small></div></li>)}</ul>);
  return wrap(g.integrations?.webSearch ? "Research summary" : "Research summary · from Gogo’s knowledge, not live-checked", <><ul style={{ margin: 0, paddingLeft: "1.2em" }}>{c.points.map((x, i) => <li key={i}>{x}</li>)}</ul>{c.note && <div className="small muted">{c.note}</div>}</>);
}

// ---------- execution trace ----------
export function RunCard({ title, steps, status, live, defaultOpen }: { title: string; steps: RunStep[]; status: string; live?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const done = steps.filter((s) => s.status === "completed").length;
  const head = live ? `Working on: ${title}` : status === "waiting" ? `Waiting for you: ${title}` : status === "failed" ? `Didn’t finish: ${title}` : status === "stopped" ? `Stopped: ${title}` : `Done: ${title}`;
  return (
    <details className="run" open={open || undefined} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>{live && <span className="dots"><i /><i /><i /></span>}<span className="grow">{head}</span><Pill s={live ? "running" : status === "done" ? "completed" : status} /><span className="small faint">{done}/{steps.length}</span><span className="chev"><Icon name="chev" size={16} /></span></summary>
      <ol className="steps">{steps.map((s) => <li key={s.id} className={s.status}><span className="si">{s.status === "completed" ? <Icon name="check" /> : s.status === "failed" || s.status === "blocked" ? <Icon name="x" /> : null}</span><div>{s.label}{s.detail && <small>{s.detail}</small>}</div></li>)}</ol>
    </details>
  );
}

// ---------- cards for things Gogo created ----------
export function RefCard({ r, convId, active, onContinueWithout }: { r: Ref; convId: string | null; active: boolean; onContinueWithout: (svc: string) => void }) {
  const g = useGogo(); const confirm = useConfirm();
  if (r.kind === "task") {
    const t = g.tasks.find((x) => x.id === r.id);
    if (!t) return <div className="rc"><div className="rc-h"><div className="grow"><h4>{r.label}</h4><div className="kind">Task · {g.loaded ? "deleted" : "loading"}</div></div></div></div>;
    const done = t.status === "done";
    return (
      <div className="rc"><div className="rc-h"><Check done={done} onClick={() => g.update("tasks", t.id, { status: done ? "open" : "done", completed_at: done ? null : new Date().toISOString() })} /><div className="grow"><h4>{t.title}</h4><div className="kind">{t.remind_before_minutes != null ? "Reminder" : "Task"} · {t.category}</div></div><Pill s={done ? "completed" : "scheduled"} /></div>
        <div className="rc-b"><dl className="kv"><dt>Due</dt><dd>{t.due_at ? fmtFull(t.due_at, g.fmt) : "No date"}</dd>{t.recurrence !== "none" && <><dt>Repeats</dt><dd>{recurrenceText(t)}</dd></>}{t.remind_before_minutes != null && <><dt>Reminder</dt><dd>{remindText(t.remind_before_minutes)}</dd></>}<dt>Priority</dt><dd>{t.priority}</dd></dl></div>
        <div className="rc-f"><button className="btn sm" onClick={() => g.openModal(<TaskModal task={t} />)}><Icon name="edit" /> Edit</button><button className="btn sm ghost" onClick={() => confirm("Delete this task?", `“${t.title}” will be removed.`, "Delete task", () => g.remove("tasks", t.id))}>Delete</button></div></div>);
  }
  if (r.kind === "approval") return <ApprovalCard id={r.id} label={r.label} />;
  if (r.kind === "automation") {
    const a = g.automations.find((x) => x.id === r.id);
    if (!a) return <div className="rc"><div className="rc-h"><div className="grow"><h4>{r.label}</h4><div className="kind">Routine · discarded</div></div></div></div>;
    return (
      <div className="rc"><div className="rc-h"><div className="grow"><h4>{a.name}</h4><div className="kind">Recurring routine</div></div>{a.active ? <Pill s="scheduled" /> : <span className="pill">Off</span>}</div>
        <div className="rc-b">{a.description && <div>{a.description}</div>}<dl className="kv"><dt>Each run</dt><dd>{a.instructions}</dd><dt>Schedule</dt><dd>{scheduleText(a)}</dd><dt>Permission</dt><dd>{a.permission === "draft_only" ? "Only prepares drafts" : "Asks before anything consequential"}</dd><dt>Next run</dt><dd>{a.active && a.next_run_at ? fmtFull(a.next_run_at, g.fmt) : "Not scheduled until you turn it on"}</dd></dl></div>
        <div className="rc-f">{a.active ? <button className="btn sm" onClick={() => g.update("automations", a.id, { active: false })}>Pause</button> : <button className="btn sm primary" onClick={async () => { await g.update("automations", a.id, { active: true, confirmed: true, next_run_at: nextRun(a, g.prefs.timezone), due_noted_at: null }); await g.log({ kind: "automation", title: "Routine turned on: " + a.name, status: "scheduled", conversation_id: a.conversation_id }); g.toast("Routine is on"); }}>Turn on</button>}
          <button className="btn sm" onClick={() => g.openModal(<AutomationModal auto={a} />)}><Icon name="edit" /> Edit</button><button className="btn sm ghost" onClick={() => g.remove("automations", a.id)}>Discard</button></div></div>);
  }
  if (r.kind === "project") {
    const p = g.projects.find((x) => x.id === r.id); if (!p) return null;
    return <div className="rc"><div className="rc-h"><div className="grow"><h4>{p.name}</h4><div className="kind">Project</div></div><Pill s={p.status === "done" ? "completed" : "in_progress"} /></div>{(p.purpose || p.next_step) && <div className="rc-b">{p.purpose && <div>{p.purpose}</div>}{p.next_step && <div className="small muted">Next: {p.next_step}</div>}</div>}<div className="rc-f"><a className="btn sm" href={`/projects/${p.id}`}>Open project</a></div></div>;
  }
  if (r.kind === "handover") {
    const sess = g.sess?.session.sid === r.id ? g.sess.session : null;
    return (
      <div className="rc handover-card"><div className="rc-h"><span className="svc-ico">✋</span><div className="grow"><div className="kind">Your turn in the browser</div><h4>{r.label}</h4></div>{active ? <span className="pill wait">Waiting for you</span> : <span className="pill ok">Done</span>}</div>
        {active && <div className="rc-b"><p className="small muted" style={{ margin: 0 }}>Gogo never types passwords, codes or card details. Click into the session window and type it yourself, then tap <b>I’m done</b>.</p></div>}
        {active && <div className="rc-f">
          <button className="btn sm" onClick={() => g.setSess({ session: sess || { sid: r.id, kind: "live", title: "Browser", url: "", fields: [] }, animate: false, min: false, plan: false, convId })}>Show window</button>
          <button className="btn sm primary" onClick={() => onContinueWithout("__done__" + r.id)}>I’m done, carry on</button>
        </div>}
      </div>);
  }
  if (r.kind === "connect") {
    const s = SERVICES[r.id]; if (!s) return null; const google = s.provider === "google";
    const conn = g.connected_services.some((c) => c.service === r.id && c.status === "connected");
    return (
      <div className="rc connect-card"><div className="rc-h"><span className="svc-ico">{google ? <GoogleG /> : s.icon}</span><div className="grow"><div className="kind">Gogo needs access</div><h4>{google ? "Connect your Google account" : `Connect ${s.name}`}</h4></div>{conn ? <Pill s="confirmed">Connected</Pill> : <span className="pill">Not connected</span>}</div>
        <div className="rc-b">{r.label && <div>{r.label}</div>}<div className="small muted">{google ? "One Google sign-in gives Gogo access to your Gmail, Calendar and Drive:" : "If connected, Gogo could:"}</div><ul className="perm">{(google ? GOOGLE_PERMS.slice(1) : s.perms).map((p) => <li key={p}><Icon name="check" size={14} />{p}</li>)}</ul></div>
        {active && !conn && <div className="rc-f"><button className={`btn sm ${google ? "google-btn" : "primary"}`} onClick={() => g.openModal(<ConnectModal service={r.id} returnTo={convId ? `/chat/${convId}` : "/chat"} onContinueWithout={() => onContinueWithout(r.id)} />)}>{google ? <><GoogleG size={16} /> Continue with Google</> : `Connect ${s.name}`}</button><button className="btn sm" onClick={() => onContinueWithout(r.id)}>Continue without connecting</button></div>}
        {active && conn && <div className="rc-f"><button className="btn sm primary" onClick={() => onContinueWithout("__connected__" + r.id)}>Carry on with {s.name}</button></div>}
      </div>);
  }
  return null;
}

const AP_EXPLAIN = (type: string, via: string | null, canSend: boolean) =>
  canSend ? `Approving sends this through ${SERVICES[via!].name}. Gogo then checks that it arrived in your Sent folder.`
  : type === "email" || type === "message" ? "No email or messaging service is connected, so approving won’t send anything. It keeps this as your final draft for you to send yourself."
  : "No booking or payment service is connected, so Gogo can’t carry this out. Approving records your decision and adds a task for you to complete it.";

export function ApprovalCard({ id, label }: { id: string; label?: string }) {
  const g = useGogo(); const a = g.approvals.find((x) => x.id === id);
  const [edit, setEdit] = useState(false); const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ recipient: "", subject: "", body: "" });
  if (!a) return <div className="rc"><div className="rc-h"><div className="grow"><h4>{label || "Approval"}</h4><div className="kind">{g.loaded ? "Removed" : "Loading"}</div></div></div></div>;
  const isMsg = a.type === "email" || a.type === "message";
  const canSend = a.type === "email" && !!a.via && g.connected_services.some((c) => c.service === a.via && c.status === "connected");
  const pill = a.state === "awaiting" ? (a.result === "failed" ? <Pill s="failed">Not sent · try again</Pill> : <Pill s="awaiting_approval" />) : a.state === "rejected" ? <Pill s="rejected" />
    : a.result === "confirmed" ? <Pill s="confirmed">Sent · confirmed</Pill> : a.result === "submitted" ? <Pill s="submitted">Sent · awaiting confirmation</Pill> : a.result === "not_sent" ? <Pill s="approved">Approved · not sent</Pill> : <Pill s="waiting">Approved · for you to complete</Pill>;
  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    try { const r = await g.api<{ message: string }>(`/api/approvals/${a.id}`, { method: "POST", body: JSON.stringify({ decision }) }); g.toast(r.message); await g.refresh("approvals", a.id); await g.refresh("tasks"); await g.refresh("activity_logs"); }
    catch (e) { g.toast((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="rc ap-card" style={{ borderColor: a.state === "awaiting" ? "var(--gold)" : "var(--line)" }}>
      <div className="rc-h"><div className="grow"><div className="kind">{a.state === "awaiting" ? "Gogo is ready to…" : "Prepared by Gogo"}</div><h4>{a.title}</h4></div>{pill}</div>
      <div className="rc-b">
        {edit ? <>
          <div className="field"><label htmlFor={`r-${a.id}`}>{isMsg ? "To" : "With"}</label><input className="input" id={`r-${a.id}`} value={draft.recipient} onChange={(e) => setDraft({ ...draft, recipient: e.target.value })} /></div>
          {a.type !== "message" && <div className="field"><label htmlFor={`s-${a.id}`}>Subject</label><input className="input" id={`s-${a.id}`} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} /></div>}
          <div className="field"><label htmlFor={`b-${a.id}`}>Draft</label><textarea className="input" id={`b-${a.id}`} rows={8} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></div>
        </> : <>
          <dl className="kv">{a.recipient && <><dt>{isMsg ? "To" : "With"}</dt><dd>{a.recipient}</dd></>}{a.subject && <><dt>Subject</dt><dd>{a.subject}</dd></>}{a.amount != null && <><dt>Cost</dt><dd>{a.currency} {Number(a.amount).toLocaleString()}</dd></>}{a.details.map((d, i) => <span key={i} style={{ display: "contents" }}><dt>{d.label}</dt><dd>{d.value}</dd></span>)}</dl>
          {a.body && <div className="draft">{a.body}</div>}
          {a.consequence && <div className="note bad">{a.consequence}</div>}
          {a.state === "awaiting" && <div className="note">{AP_EXPLAIN(a.type, a.via, canSend)}</div>}
          {a.result === "failed" && a.result_detail && <div className="note bad">Last attempt failed: {a.result_detail}</div>}
          {a.state !== "awaiting" && <div className="small muted">{a.state === "rejected" ? "Rejected" : "Approved"} {rel(a.decided_at, g.fmt)}. {a.result_detail || (a.state === "rejected" ? "Nothing was done." : "")}</div>}
        </>}
      </div>
      <div className="rc-f">
        {a.state === "awaiting" && (edit
          ? <><button className="btn sm primary" onClick={async () => { await g.update("approvals", a.id, draft); setEdit(false); g.toast("Draft updated"); }}>Save changes</button><button className="btn sm ghost" onClick={() => setEdit(false)}>Cancel</button></>
          : <><button className="btn sm primary" disabled={busy} onClick={() => decide("approve")}><Icon name="check" /> {busy ? "Working…" : canSend ? "Approve and send" : "Approve"}</button>
            <button className="btn sm" disabled={busy} onClick={() => { setDraft({ recipient: a.recipient, subject: a.subject, body: a.body }); setEdit(true); }}><Icon name="edit" /> Edit</button>
            <button className="btn sm danger" disabled={busy} onClick={() => decide("reject")}>Reject</button></>)}
        {a.state === "approved" && a.body && <button className="btn sm" onClick={() => navigator.clipboard.writeText((a.subject ? "Subject: " + a.subject + "\n\n" : "") + a.body).then(() => g.toast("Copied"))}>Copy draft</button>}
      </div>
    </div>
  );
}

export function SessionCard({ s, convId }: { s: BrowserSession; convId: string | null }) {
  const g = useGogo(); const email = s.kind === "email"; const live = s.kind === "live"; const done = live && s.status === "completed";
  const host = (() => { try { return new URL(s.url).host.replace(/^www\./, ""); } catch { return ""; } })();
  return (
    <div className="rc sess-card"><div className="rc-h"><span className="sdot"><Icon name={done ? "check" : "act"} /></span><div className="grow"><h4>{live ? (host ? `Browsed ${host}` : "Browser session") : s.title}</h4><div className="kind">{live ? `Browser session ${s.sid}${s.resumedFrom ? ` · carried on from ${s.resumedFrom}` : ""} · real browsing` : email ? `Compose session ${s.sid} · draft, not sent` : `Browser session ${s.sid} · preview, no website visited`}</div></div>{done && <span className="pill ok">Completed</span>}</div>
      {done && s.result?.summary && <div className="rc-b"><div className="small">{s.result.summary}</div></div>}
      <div className="rc-f"><button className="btn sm" onClick={() => g.setSess({ session: s, animate: false, min: false, plan: false, convId })}>{done ? "Show results" : "Show window"}</button>
        {!email && s.url && <a className={`btn sm ${live ? "" : "primary"}`} href={s.url} target="_blank" rel="noopener noreferrer">{live ? "Open the page" : "Open live search"}</a>}</div></div>
  );
}
