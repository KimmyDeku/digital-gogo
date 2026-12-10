"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useGogo, type OutAttachment } from "@/components/app/store";
import { Icon, Mark } from "@/components/ui/icons";
import { Dots } from "@/components/ui/bits";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { md, splitCards } from "@/lib/markdown";
import { fmtDate, partsIn, rel, startOfDayIn } from "@/lib/dates";
import { useNow } from "@/components/app/Shell";
import { SERVICES } from "@/lib/services";
import type { BrowserSession, Message, MessageMeta, Ref, RunStep } from "@/lib/types";
import { RefCard, RichCard, RunCard, SessionCard } from "./Cards";
import { Composer } from "./Composer";

const SUGGEST = ["Book a flight to Tokyo from Harare", "Find three affordable hotels in Victoria Falls", "Remind me to pay my insurance next Friday", "Draft a reply to a client"];

export function ChatView({ convId }: { convId: string | null }) {
  const g = useGogo(); const router = useRouter(); const sp = useSearchParams(); const confirm = useConfirm();
  const conv = convId ? g.conversations.find((c) => c.id === convId) : null;
  const msgs = useMemo(() => (convId ? g.messages[convId] : []) || [], [g.messages, convId]);
  const [loading, setLoading] = useState(!!convId);
  const [seed, setSeed] = useState("");
  const thread = useRef<HTMLDivElement>(null); const [far, setFar] = useState(false);
  const live = g.run && (g.run.convId === convId || (!convId && !g.run.convId)) ? g.run : null;
  const projectId = conv?.project_id ?? sp.get("project");

  useEffect(() => { if (!convId) return; setLoading(true); g.loadMessages(convId).finally(() => setLoading(false)); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId]);

  // Return from an OAuth sign-in: confirm, then let Gogo carry on.
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    const ok = sp.get("connected"), err = sp.get("connect_error");
    if (!ok && !err) return; handled.current = true;
    router.replace(convId ? `/chat/${convId}` : "/chat");
    if (err) { g.openModal(<Modal title="Couldn’t connect" submit="OK"><p className="muted">{err.replace(/^not_configured:\w+:/, "This server isn’t set up for that service yet: ")}</p></Modal>); return; }
    const names = ok!.split(",").map((s) => SERVICES[s]?.name).filter(Boolean).join(" and ");
    g.toast(`${names} connected`);
    if (convId) send(`I've connected ${names}. Please carry on.`, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);

  // Keep the newest message in view.
  const count = msgs.length + (live ? live.text.length + live.steps.length + live.refs.length : 0);
  useEffect(() => { const t = thread.current; if (!t) return; if (t.scrollHeight - t.scrollTop - t.clientHeight < 160 || g.sess) t.scrollTop = t.scrollHeight; }, [count, g.sess]);
  useEffect(() => { const t = thread.current; if (t) t.scrollTop = t.scrollHeight; }, [loading]);
  useEffect(() => { if (g.sess && g.sess.convId && g.sess.convId !== convId) g.setSess(null); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId]);

  function send(text: string, atts: OutAttachment[]) { g.send({ convId, projectId: projectId || null, text, attachments: atts }); }
  const continueWithout = (svc: string) => {
    if (svc.startsWith("__done__")) { send("I've done my part in the browser. Please carry on.", []); return; }
    if (svc.startsWith("__connected__")) { send(`${SERVICES[svc.slice(13)].name} is connected. Please carry on.`, []); return; }
    send(`Continue without connecting ${SERVICES[svc]?.name || svc}. Write it for me and I’ll send it myself.`, []);
  };

  // While a run is live, the server has already stored the user's message; hide the duplicate.
  const shown = live && msgs.length && msgs[msgs.length - 1].role === "user" && msgs[msgs.length - 1].content === live.userText ? msgs.slice(0, -1) : msgs;
  const lastId = shown[shown.length - 1]?.id;
  const sessMode = g.sess && (!g.sess.convId || g.sess.convId === (live?.convId ?? convId)) ? (g.sess.min ? "with-pill" : "with-sess") : "";

  let lastDay = -1;
  const day = (iso: string) => { const d = startOfDayIn(g.fmt.timezone, Date.parse(iso)); if (d === lastDay) return null; lastDay = d; return <div className="daysep">{fmtDate(iso, g.fmt, { weekday: "long", day: "numeric", month: "long" })}</div>; };

  return (
    <div className={`chatwrap ${sessMode}`}>
      <div className="chat-title glass">
        <button className="icon-btn" onClick={() => dispatchEvent(new Event("gogo-recents"))} aria-label="Recent conversations" title="Recents"><Icon name="history" /></button>
        <span>{conv ? conv.title : "New conversation"}</span>
        {conv && <>
          <button className="icon-btn" aria-label="Rename conversation" onClick={() => g.openModal(<Modal title="Rename conversation" submit="Save" onSubmit={async (fd) => { const t = String(fd.get("t") || "").trim(); if (!t) return false; await g.update("conversations", conv.id, { title: t.slice(0, 120) }); }}><div className="field"><label htmlFor="m-ct">Title</label><input className="input" id="m-ct" name="t" defaultValue={conv.title} required /></div></Modal>)}><Icon name="edit" /></button>
          <button className="icon-btn" aria-label="Delete conversation" onClick={() => confirm("Delete this conversation?", "Its messages will be erased. Tasks, approvals and activity it created are kept.", "Delete conversation", async () => { await g.remove("conversations", conv.id); router.push("/chat"); })}><Icon name="trash" /></button>
        </>}
        <Link className="icon-btn" href="/chat" aria-label="New conversation"><Icon name="plus" /></Link>
      </div>

      <div className="thread" id="thread" ref={thread} onScroll={(e) => { const t = e.currentTarget; setFar(t.scrollHeight - t.scrollTop - t.clientHeight > 240); }}>
        <div className="thread-inner">
          {convId && !conv && g.loaded && !live && <div className="bubble">This conversation isn’t here. It may have been deleted. <Link href="/chat">Start a new one</Link>.</div>}
          {!convId && !live && (
            <div className="empty-chat"><Mark size={44} /><Greeting />
              <p className="small" style={{ maxWidth: "40ch", margin: "0 auto 14px" }}>Ask a question or hand over something that needs doing. Gogo shows its work and asks before anything is sent, booked or paid.</p>
              <div className="chips" style={{ justifyContent: "center" }}>{SUGGEST.map((q) => <button key={q} className="chip glass" onClick={() => setSeed(q + " ")}>{q}</button>)}</div>
              <Attention onAsk={(q) => send(q, [])} />
              {(g.integrations?.ai || g.integrations?.local) && <p className="mode-note">{g.integrations.ai ? <>Preview mode: no AI key is set, so replies are scripted examples. </> : null}{g.integrations.local ? <>Local mode: your data is saved on this computer.</> : null}</p>}
            </div>
          )}
          {conv?.project_id && <Link className="ctx-chip glass" href={`/projects/${conv.project_id}`}><Icon name="proj" size={15} /> {g.projects.find((p) => p.id === conv.project_id)?.name || "Project"} · project conversation</Link>}
          {loading && !shown.length && <div className="thinking" style={{ justifyContent: "center" }}><Dots /> Loading conversation</div>}
          {shown.map((m) => <div key={m.id} style={{ display: "contents" }}>{day(m.created_at)}{m.role === "user" ? <UserMsg m={m} /> : <AiMsg meta={m.meta} text={m.content} convId={convId} projectId={projectId || null} active={m.id === lastId && !live} onContinueWithout={continueWithout} />}</div>)}
          {live && <>
            {day(new Date().toISOString())}
            <div className="msg user glass">{live.userText}{live.attachmentNames.length > 0 && <div className="atts">{live.attachmentNames.map((n) => <span className="att" key={n}><Icon name="file" size={15} /><span>{n}</span></span>)}</div>}</div>
            <div className="receipt" aria-live="polite">{live.reading ? <><Dots /> Reading</> : "Read"}</div>
            <AiMsg live text={live.text} convId={live.convId} projectId={projectId || null} active={false} onContinueWithout={continueWithout}
              meta={{ refs: live.refs, sessions: live.sessions, sources: live.sources, error: live.error || undefined, run: live.steps.length > 1 ? { title: live.userText.slice(0, 70), status: "done", steps: live.steps } : undefined }} />
          </>}
        </div>
      </div>
      <div className="dock">
        <button className={`jump glass ${far ? "show" : ""}`} onClick={() => thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: "smooth" })} aria-label="Jump to latest"><Icon name="down" /></button>
        <Composer placeholder="Message Gogo" onSend={send} initial={seed} autoFocus={!convId} />
      </div>
    </div>
  );
}

function UserMsg({ m }: { m: Message }) {
  return <div className="msg user glass">{m.content}{m.attachments?.length > 0 && <div className="atts">{m.attachments.map((a, i) => <span className="att" key={i}><Icon name={a.kind === "image" ? "img" : "file"} size={15} /><span>{a.name}</span></span>)}</div>}</div>;
}

function AiMsg({ meta, text, live, convId, projectId, active, onContinueWithout }: { meta: MessageMeta; text: string; live?: boolean; convId: string | null; projectId: string | null; active: boolean; onContinueWithout: (s: string) => void }) {
  const g = useGogo();
  const refs = (meta.refs || []).filter((r, i, a) => a.findIndex((x) => x.kind === r.kind && x.id === r.id) === i);
  // A "waiting" run is shown as done once the user has acted on everything it was waiting for.
  let run = meta.run;
  if (run && !live && run.status === "waiting") {
    const pending = refs.some((r: Ref) => r.kind === "handover" ? active : r.kind === "approval" ? g.approvals.find((a) => a.id === r.id)?.state === "awaiting" : r.kind === "automation" ? g.automations.some((a) => a.id === r.id && !a.confirmed) : r.kind === "connect" ? active : false);
    if (!pending) run = { ...run, status: "done", steps: run.steps.map((s: RunStep) => (s.status === "waiting" ? { ...s, status: "completed", detail: undefined, label: /approval/i.test(s.label) ? "You decided" : /^Your turn/i.test(s.label) ? "You did your part in the browser" : /connect/i.test(s.label) ? "You chose how to continue" : "You reviewed it" } : s)) };
  }
  const pieces = splitCards(text || "", !!live);
  return (
    <div className="msg ai"><div className="body">
      {(meta.sessions || []).map((s: BrowserSession) => <SessionCard key={s.sid} s={s} convId={convId} />)}
      {run && <RunCard title={run.title} steps={run.steps} status={run.status} live={live} defaultOpen={live && !(meta.sessions || []).length} />}
      {live && !text && !refs.length && !(meta.sessions || []).length && (!run || run.steps.length < 2) && !meta.error && <div className="bubble thinking"><Dots /></div>}
      {pieces.map((p, i) => p.t === "md" ? <div key={i} className="bubble md" dangerouslySetInnerHTML={{ __html: md(p.v) }} /> : p.t === "card" ? <RichCard key={i} raw={p.v} convId={convId} projectId={projectId} /> : <div key={i} className="bubble thinking"><Dots /> Preparing details</div>)}
      {refs.map((r) => <RefCard key={r.kind + r.id} r={r} convId={convId} active={active} onContinueWithout={onContinueWithout} />)}
      {(meta.sources || []).length > 0 && <div className="sources" aria-label="Sources">{meta.sources!.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" title={s.url}>{s.title || s.url}</a>)}</div>}
      {meta.note && <div className="note">{meta.note}</div>}
      {meta.error && <div className="err-note" role="alert">{meta.error}</div>}
    </div></div>
  );
}

/** "Good evening, Kimberly." Worked out in the browser from this device's clock, so it's always right. */
function Greeting() {
  const g = useGogo(); const now = useNow();
  const [mounted, setMounted] = useState(false); useEffect(() => setMounted(true), []);
  const name = g.prefs.preferred_name || (g.profile.full_name || "").split(" ")[0];
  if (!mounted) return <h3>What can Gogo take care of?</h3>;
  const h = partsIn(g.fmt.timezone, now).h;
  const greet = h >= 5 && h < 12 ? "Good morning" : h >= 12 && h < 17 ? "Good afternoon" : "Good evening";
  return <h3>{greet}{name ? `, ${name}` : ""}. What can Gogo take care of?</h3>;
}

/** The few things waiting on the user (approvals, due routines, overdue tasks), shown on the new-chat page. */
function Attention({ onAsk }: { onAsk: (q: string) => void }) {
  const g = useGogo(); const router = useRouter(); const now = Date.now();
  const items: { key: string; text: string; act: string; run: () => void }[] = [];
  g.approvals.filter((a) => a.state === "awaiting").slice(0, 3).forEach((a) => items.push({ key: "a" + a.id, text: `“${a.title}” is waiting for your approval`, act: "Review", run: () => router.push(a.conversation_id ? `/chat/${a.conversation_id}` : "/activity") }));
  g.automations.filter((a) => a.active && a.trigger === "schedule" && a.next_run_at && Date.parse(a.next_run_at) <= now).slice(0, 2).forEach((a) => items.push({ key: "r" + a.id, text: `Your routine “${a.name}” is due`, act: "Run now", run: () => g.send({ convId: null, text: "", automationId: a.id }) }));
  g.tasks.filter((t) => t.status !== "done" && t.due_at && Date.parse(t.due_at) < now).sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!)).slice(0, 3).forEach((t) => items.push({ key: "t" + t.id, text: `“${t.title}” was due ${rel(t.due_at, g.fmt)}`, act: "Help me", run: () => onAsk(`Help me deal with this overdue task: ${t.title}`) }));
  if (!items.length) return null;
  return (
    <div className="attn-mini glass" aria-label="Needs your attention">
      <h4>Needs your attention</h4>
      {items.slice(0, 5).map((x) => <div key={x.key} className="attn-row"><span className="grow">{x.text}</span><button className="btn sm" onClick={x.run}>{x.act}</button></div>)}
    </div>
  );
}
