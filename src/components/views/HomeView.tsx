"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useGogo } from "@/components/app/store";
import { Composer } from "@/components/chat/Composer";
import { Check } from "@/components/ui/bits";
import { TaskModal } from "@/components/app/modals";
import { Icon } from "@/components/ui/icons";
import { fmtDate, fmtTime, nextRun, partsIn, rel, scheduleText, startOfDayIn, trunc, DAY } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { ActivityRow, completeTask } from "./shared";

const PANELS: Record<string, { name: string; ask: string; empty: string }> = {
  today: { name: "Today’s schedule", ask: "Help me plan today around my tasks", empty: "Nothing due today. Connect a calendar in Settings to see your events here." },
  priority: { name: "Priority tasks", ask: "Help me prioritise my tasks", empty: "No high-priority tasks." },
  followups: { name: "Follow-ups", ask: "Help me with my follow-ups", empty: "No follow-ups. Ask Gogo to track a reply you’re waiting on." },
  bills: { name: "Upcoming bills", ask: "Help me manage my upcoming bills", empty: "No bills tracked yet. Tell Gogo when a bill is due." },
  travel: { name: "Travel overview", ask: "Help me organise my travel", empty: "No trips on the go." },
  reminders: { name: "Personal reminders", ask: "Set a reminder for me", empty: "No personal reminders set." },
  projects: { name: "Active projects", ask: "Give me a status update on my projects", empty: "No active projects." },
};
const PROMPTS = ["Plan my day", "Get ready for a trip", "Review my bills", "Draft a follow-up"];

interface Card { key: string; tone: string; ctx: string; src: string; acts: { label: string; primary?: boolean; run: () => void }[] }

export function HomeView() {
  const g = useGogo(); const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set()); const [customizing, setCustomizing] = useState(false); const [seed, setSeed] = useState("");
  const now = Date.now(); const tz = g.prefs.timezone;
  const open = g.tasks.filter((t) => t.status !== "done");
  const byDue = (a: Task, b: Task) => (a.due_at ? Date.parse(a.due_at) : 9e15) - (b.due_at ? Date.parse(b.due_at) : 9e15);
  const name = g.prefs.preferred_name || g.profile.full_name.split(" ")[0];
  const h = partsIn(tz, now).h; const greet = h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const ask = (q: string) => { g.send({ convId: null, text: q }); router.push("/chat"); };
  const panels = (g.prefs.panels || []).filter((p) => PANELS[p]);
  const calConnected = g.connected_services.some((c) => ["google_calendar", "outlook"].includes(c.service));
  const [events, setEvents] = useState<{ title: string; start: string; end: string }[]>([]);
  useEffect(() => { if (!calConnected) return; fetch("/api/calendar?hours=48").then((r) => r.json()).then((j) => setEvents(j.events || [])).catch(() => {}); }, [calConnected]);

  const cards = useMemo<Card[]>(() => {
    const out: Card[] = []; const due = (t: Task) => (t.due_at ? Date.parse(t.due_at) : 0);
    g.approvals.filter((a) => a.state === "awaiting").forEach((a) => out.push({ key: "ap" + a.id, tone: "", ctx: `Gogo has prepared “${a.title}” and needs your approval.`, src: `Drafted ${rel(a.created_at, g.fmt)} · nothing sent yet`,
      acts: [{ label: "Review", primary: true, run: () => router.push(a.conversation_id ? `/chat/${a.conversation_id}` : "/activity") }] }));
    g.automations.filter((a) => a.active && a.trigger === "schedule" && a.next_run_at && Date.parse(a.next_run_at) <= now).forEach((a) => out.push({ key: "au" + a.id + a.next_run_at, tone: "calm", ctx: `Your routine “${a.name}” is due.`, src: scheduleText(a),
      acts: [{ label: "Run now", primary: true, run: () => { g.send({ convId: null, text: "", automationId: a.id }); router.push("/chat"); } }, { label: "Skip this time", run: () => g.update("automations", a.id, { next_run_at: nextRun(a, tz, Date.now() + 60_000), due_noted_at: null }) }] }));
    g.automations.filter((a) => !a.confirmed).forEach((a) => out.push({ key: "auc" + a.id, tone: "calm", ctx: `Gogo suggested a routine: “${a.name}”. It’s off until you turn it on.`, src: scheduleText(a),
      acts: [{ label: "Turn on", primary: true, run: async () => { await g.update("automations", a.id, { active: true, confirmed: true, next_run_at: nextRun(a, tz) }); g.toast("Routine is on"); } }, { label: "Discard", run: () => g.remove("automations", a.id) }] }));
    open.filter((t) => t.due_at && due(t) < now).sort(byDue).slice(0, 4).forEach((t) => out.push({ key: "od" + t.id + t.due_at, tone: "urgent", ctx: `“${t.title}” was due ${rel(t.due_at, g.fmt)}.`, src: `${t.category} · added by ${t.source === "Gogo" ? "Gogo" : "you"}`,
      acts: [{ label: "Mark as handled", primary: true, run: () => completeTask(g, t.id) }, { label: "Tomorrow", run: () => g.update("tasks", t.id, { due_at: new Date(Math.max(due(t), now) + DAY).toISOString(), reminded_at: null }) }, { label: "View details", run: () => g.openModal(<TaskModal task={t} />) }] }));
    open.filter((t) => t.due_at && due(t) >= now && due(t) < now + 3 * DAY && ["Bills", "Finance"].includes(t.category)).forEach((t) => out.push({ key: "bl" + t.id, tone: "", ctx: `${t.title} is due ${rel(t.due_at, g.fmt)}.`, src: t.remind_before_minutes != null ? "Reminder set" : "No reminder yet",
      acts: [{ label: "View details", run: () => g.openModal(<TaskModal task={t} />) }, ...(t.remind_before_minutes == null ? [{ label: "Set reminder", run: () => g.update("tasks", t.id, { remind_before_minutes: 1440, reminded_at: null }) }] : []), { label: "Mark as handled", primary: true, run: () => completeTask(g, t.id) }] }));
    open.filter((t) => t.category === "Follow-up" && t.due_at && due(t) >= now && due(t) < now + 2 * DAY).forEach((t) => out.push({ key: "fu" + t.id, tone: "", ctx: `Follow-up due ${rel(t.due_at, g.fmt)}: ${t.title}.`, src: t.description ? trunc(t.description, 80) : "Follow-up",
      acts: [{ label: "Draft response", primary: true, run: () => ask(`Draft a follow-up message for: ${t.title}${t.description ? " — " + t.description : ""}`) }, { label: "Remind me later", run: () => g.update("tasks", t.id, { due_at: new Date(due(t) + DAY).toISOString(), reminded_at: null }) }] }));
    open.filter((t) => t.category === "Travel" && t.due_at && due(t) >= now && due(t) < now + 14 * DAY).slice(0, 2).forEach((t) => out.push({ key: "tr" + t.id, tone: "calm", ctx: `Coming up ${rel(t.due_at, g.fmt)}: ${t.title}.`, src: "Travel",
      acts: [{ label: "Organise trip", primary: true, run: () => ask(`Help me organise this trip and prepare an itinerary: ${t.title}`) }] }));
    // Real calendar clashes (only when a calendar is connected).
    const timed = events.filter((e) => e.start.includes("T")).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    for (let i = 1; i < timed.length; i++) {
      const a = timed[i - 1], b = timed[i];
      if (Date.parse(b.start) < Date.parse(a.end)) {
        out.push({ key: "cal" + a.start + b.start, tone: "urgent", ctx: `“${a.title}” and “${b.title}” overlap ${rel(b.start, g.fmt)}.`, src: "From your calendar",
          acts: [{ label: "Review conflict", primary: true, run: () => ask(`My calendar has “${a.title}” (${a.start}–${a.end}) overlapping with “${b.title}” (${b.start}–${b.end}). Help me sort it out.`) }, { label: "Suggest alternatives", run: () => ask(`Check my calendar and suggest alternative times for “${b.title}”, which clashes with “${a.title}”.`) }] });
        break;
      }
    }
    return out.filter((c) => !hidden.has(c.key)).slice(0, 8);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.tasks, g.approvals, g.automations, hidden, g.fmt, events]);

  const items = (id: string) => {
    const n = g.prefs.panel_options?.[id]?.count || 5; const eod = startOfDayIn(tz) + DAY;
    let list: Task[] = [];
    if (id === "today") list = open.filter((t) => t.due_at && Date.parse(t.due_at) < eod);
    if (id === "priority") list = open.filter((t) => t.priority === "high");
    if (id === "followups") list = open.filter((t) => t.category === "Follow-up");
    if (id === "bills") list = open.filter((t) => ["Bills", "Finance"].includes(t.category));
    if (id === "travel") list = open.filter((t) => t.category === "Travel");
    if (id === "reminders") list = open.filter((t) => t.remind_before_minutes != null && t.due_at && ["General", "Family", "Health", "Home"].includes(t.category));
    return list.sort(byDue).slice(0, n);
  };
  const movePanel = (id: string, d: number) => { const ps = panels.slice(); const i = ps.indexOf(id), j = i + d; if (j < 0 || j >= ps.length) return; [ps[i], ps[j]] = [ps[j], ps[i]]; g.savePrefs({ panels: ps }); };
  const recent = g.activity_logs.slice().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 6);
  const fresh = g.loaded && !g.tasks.length && !g.conversations.length;

  return (
    <div className="view">
      {(g.integrations?.ai || g.integrations?.local) && <div className="banner">
        {g.integrations.ai && <><b>Preview mode.</b> No AI key is set, so Gogo’s replies are scripted examples, though everything it creates is real. Add <code className="code">ANTHROPIC_API_KEY</code> to <code className="code">.env.local</code> for full answers. </>}
        {g.integrations.local && <><b>Local mode.</b> Your account and data are saved on this computer in the <code className="code">.data</code> folder, with no database needed.</>}
      </div>}
      <header className="hello"><div>
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR PERSONAL ASSISTANT</div>
        <h1>{greet}{name ? `, ${name}` : ""}. What shall we take care of today?</h1>
        <div className="date">{fmtDate(now, g.fmt, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}{g.prefs.city ? " · " + g.prefs.city : ""}</div>
      </div></header>
      <div className="frieze" />
      <Composer big placeholder="Ask Gogo to organise, plan, research or take care of something…" initial={seed} onSend={(text, attachments) => { g.send({ convId: null, text, attachments }); router.push("/chat"); }} />
      <div className="starter-label">A few good places to start</div>
      <div className="chips starter-chips">{PROMPTS.map((p) => <button key={p} className="chip" onClick={() => setSeed(p + " ")}>{p}<span aria-hidden="true">↗</span></button>)}</div>

      <div className="section-h"><h2>Needs your attention</h2></div>
      <div className="grid attn">
        {!g.loaded ? <div className="faint">Loading…</div> : cards.length ? cards.map((c) => (
          <article key={c.key} className={`card acard ${c.tone}`}><div className="ctx">{c.ctx}</div><div className="src">{c.src}</div>
            <div className="acts">{c.acts.map((a) => <button key={a.label} className={`btn sm ${a.primary ? "primary" : ""}`} onClick={a.run}>{a.label}</button>)}<button className="btn ghost sm" onClick={() => setHidden((s) => new Set(s).add(c.key))}>Not now</button></div></article>))
          : fresh ? <div className="card welcome"><h3>Welcome. Tell Gogo what’s on your plate.</h3><p className="muted" style={{ margin: 0, maxWidth: "62ch" }}>Gogo keeps track of bills, follow-ups, trips and reminders, drafts messages for your approval, and organises bigger things into projects. Anything that needs your attention appears here. Nothing is sent, booked or paid without your say-so.</p></div>
          : <div className="faint">You’re all caught up.</div>}
      </div>

      <div className="section-h"><h2>Your panels</h2><div style={{ display: "flex", gap: 6 }}>
        {customizing && Object.keys(PANELS).some((p) => !panels.includes(p)) && <select className="input" style={{ width: "auto" }} value="" onChange={(e) => e.target.value && g.savePrefs({ panels: [...panels, e.target.value] })} aria-label="Add a panel"><option value="">Add a panel…</option>{Object.keys(PANELS).filter((p) => !panels.includes(p)).map((p) => <option key={p} value={p}>{PANELS[p].name}</option>)}</select>}
        <button className={`btn sm ${customizing ? "primary" : ""}`} onClick={() => setCustomizing(!customizing)}>{customizing ? "Done" : "Customise"}</button></div></div>
      <div className={`grid panels ${customizing ? "customizing" : ""}`}>
        {panels.length ? panels.map((id, i) => {
          const meta = PANELS[id];
          return (
            <section key={id} className="card panel" aria-label={meta.name}>
              <div className="ph"><h3 className="grow">{meta.name}</h3>
                {customizing ? <>
                  <button className="icon-btn" onClick={() => movePanel(id, -1)} disabled={i === 0} aria-label="Move up"><Icon name="up" /></button>
                  <button className="icon-btn" onClick={() => movePanel(id, 1)} disabled={i === panels.length - 1} aria-label="Move down"><Icon name="down" /></button>
                  <select className="input" style={{ width: "auto", padding: "4px 6px" }} value={g.prefs.panel_options?.[id]?.count || 5} onChange={(e) => g.savePrefs({ panel_options: { ...g.prefs.panel_options, [id]: { count: Number(e.target.value) } } })} aria-label="Items to show">{[3, 5, 8].map((n) => <option key={n}>{n}</option>)}</select>
                  <button className="icon-btn" onClick={() => g.savePrefs({ panels: panels.filter((x) => x !== id) })} aria-label="Remove panel"><Icon name="x" /></button>
                </> : <button className="btn ghost sm" onClick={() => setSeed(meta.ask + ": ")}>Ask Gogo</button>}
              </div>
              {id === "projects" ? (() => { const ps = g.projects.filter((p) => !p.archived && p.status !== "done").slice(0, g.prefs.panel_options?.[id]?.count || 5); return ps.length ? <ul className="plist">{ps.map((p) => <li key={p.id}><div className="t"><a href={`/projects/${p.id}`}><b>{p.name}</b></a><small>{p.next_step ? "Next: " + p.next_step : p.status}</small></div></li>)}</ul> : <div className="empty-mini">{meta.empty}</div>; })()
                : id === "today" && events.length ? <ul className="plist">{events.filter((e) => Date.parse(e.start) < startOfDayIn(tz) + DAY).map((e, i) => <li key={"e" + i}><span className="check" style={{ borderColor: "var(--gold)" }} /><div className="t"><b>{e.title}</b><small>{e.start.includes("T") ? fmtTime(e.start, g.fmt) : "All day"} · calendar</small></div></li>)}{items(id).map((t) => <li key={t.id}><Check done={false} onClick={() => completeTask(g, t.id)} /><div className="t"><b>{t.title}</b><small>{t.due_at ? fmtTime(t.due_at, g.fmt) : ""} · task</small></div></li>)}</ul>
                : (() => { const list = items(id); return list.length ? <ul className="plist">{list.map((t) => <li key={t.id}><Check done={false} onClick={() => completeTask(g, t.id)} /><div className="t"><b>{t.title}</b><small>{t.due_at ? (Date.parse(t.due_at) < now ? "Overdue · " : "") + (id === "today" ? fmtTime(t.due_at, g.fmt) : rel(t.due_at, g.fmt)) : "No date"}{t.recurrence !== "none" ? " · repeats" : ""}</small></div><span className={`prio ${t.priority}`} title={`${t.priority} priority`} /></li>)}</ul> : <div className="empty-mini">{meta.empty}</div>; })()}
            </section>);
        }) : <div className="faint">No panels. Choose Customise to add some.</div>}
      </div>

      <div className="section-h"><h2>Recent activity</h2><a href="/activity" className="small">See all activity</a></div>
      <div className="card">{recent.length ? <div className="rows">{recent.map((a) => <ActivityRow key={a.id} a={a} />)}</div> : <div className="empty-mini">Gogo’s work will be recorded here, including anything that fails.</div>}</div>
    </div>
  );
}
