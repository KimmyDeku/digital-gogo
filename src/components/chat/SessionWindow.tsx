"use client";
// Visible session window. It shows, step by step, exactly what Gogo set up from the user's request.
// Website sessions are PREVIEWS (no website is visited); email sessions are drafts that stop before Send.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BrowserSession, SessionResult } from "@/lib/types";
import { SERVICES } from "@/lib/services";
import { useGogo } from "@/components/app/store";
import { Icon, } from "@/components/ui/icons";
import { Dots } from "@/components/ui/bits";

type Phase = "start" | "load" | "fill" | "click" | "done";
const KIND: Record<string, { name: string; act: string; ico: string }> = {
  flights: { name: "Flights", act: "Search flights", ico: "✈" }, hotels: { name: "Places to stay", act: "Search stays", ico: "⌂" },
  shopping: { name: "Shopping", act: "Search products", ico: "◇" }, search: { name: "Search", act: "Search", ico: "⌕" },
  form: { name: "Form", act: "Review form", ico: "▤" }, email: { name: "New message", act: "Send", ico: "✉" },
};
const host = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return "the site"; } };

export function SessionWindow() {
  const g = useGogo(); const v = g.sess;
  if (!v) return null;
  if (v.min) return <div id="session-root"><SessionPill /></div>;
  if (v.session.kind === "live") return <div id="session-root"><LiveWindow key={v.session.sid} s={v.session} /></div>;
  return <div id="session-root"><Window key={v.session.sid} s={v.session} animate={v.animate} /></div>;
}

function SessionPill() {
  const g = useGogo(); const v = g.sess!;
  const live = v.session.kind === "live";
  return <button className="sess-pill" onClick={() => g.setSess({ ...v, min: false })}>{live && g.run && <span className="live" />}<span>{v.session.sid}</span><span style={{ opacity: .75 }}>{live ? (v.session.status === "completed" ? "Completed · see results" : g.run ? "Browsing…" : "Browser session") : v.session.kind === "email" ? "Draft ready · not sent" : "Ready · preview"}</span></button>;
}

function Window({ s, animate }: { s: BrowserSession; animate: boolean }) {
  const g = useGogo(); const v = g.sess!;
  const email = s.kind === "email"; const k = KIND[s.kind] || KIND.search;
  const svc = SERVICES[s.via || ""]; const connected = !!svc && g.connected_services.some((c) => c.service === s.via && c.status === "connected");
  const [phase, setPhase] = useState<Phase>(animate ? "start" : "done");
  const [active, setActive] = useState(-1); const [target, setTarget] = useState<"field" | "go" | null>(null);
  const [typed, setTyped] = useState<number[]>(() => s.fields.map((f) => (animate ? 0 : f.value.length)));
  const viewRef = useRef<HTMLDivElement>(null); const curRef = useRef<HTMLDivElement>(null); const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!animate) return;
    let dead = false; const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, reduce ? 0 : ms));
    (async () => {
      await wait(1000); if (dead) return; setPhase("load");
      await wait(900); if (dead) return; setPhase("fill");
      for (let i = 0; i < s.fields.length; i++) {
        const n = s.fields[i].value.length; if (!n) continue;
        setActive(i); setTarget("field"); await wait(500); if (dead) return;
        const long = n > 80, step = Math.max(1, Math.ceil(n / (long ? 80 : 16)));
        for (let c = 0; c < n; c += step) { setTyped((t) => t.map((x, j) => (j === i ? c : x))); await wait(long ? 34 : 46); if (dead) return; }
        setTyped((t) => t.map((x, j) => (j === i ? n : x))); await wait(220);
      }
      setActive(-1); setTarget("go"); await wait(600); if (dead) return;
      if (!email) { setPhase("click"); await wait(500); if (dead) return; setTarget(null); }
      setPhase("done");
    })();
    return () => { dead = true; };
  }, [animate, s, email]);

  useLayoutEffect(() => {
    const view = viewRef.current, cur = curRef.current; if (!view || !cur) return;
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    const el = target === "field" ? view.querySelector<HTMLElement>(`[data-i="${active}"]`) : target === "go" ? view.querySelector<HTMLElement>(".sim-go") : null;
    if (!el || (phase === "done" && !email)) { cur.style.opacity = "0"; return; }
    const vr = view.getBoundingClientRect(), r = el.getBoundingClientRect();
    cur.style.transform = `translate(${r.left - vr.left + Math.min(r.width * 0.7, r.width - 14)}px, ${r.top - vr.top + r.height * 0.6}px)`; cur.style.opacity = phase === "done" ? "0" : "1";
  });

  const n = s.fields.length;
  const plan = email
    ? ["Open compose session " + s.sid, `Open ${svc?.name || "email"} compose${connected ? "" : " (preview, not connected)"}`, "Enter recipient: " + s.fields[0]?.value, ...(s.type === "message" ? [] : ["Enter subject: " + (s.fields[1]?.value || "")]), "Write the message", "Stop before Send: waiting for your approval"]
    : ["Open browser session " + s.sid, "Load " + host(s.url), ...s.fields.map((f) => `Enter ${f.label.toLowerCase()}: ${f.value}`), k.act, "Hand you the live link"];
  const idx = phase === "start" ? 0 : phase === "load" ? 1 : phase === "fill" ? (target === "go" ? plan.length - (email ? 1 : 2) : 2 + Math.max(0, email && s.type === "message" && active === 2 ? 1 : active)) : phase === "click" ? plan.length - 2 : plan.length - (email ? 1 : 0);
  const addr = email ? `Draft · ${svc?.name || "email"}${connected ? "" : " not connected"}` : host(s.url);
  const val = (i: number) => (s.fields[i]?.value || "").slice(0, typed[i] ?? 0);
  const caret = (i: number) => phase === "fill" && target === "field" && active === i;

  return (
    <div className={`sess ${v.plan ? "plan-open" : ""}`} data-phase={phase} role="region" aria-label={`Session ${s.sid}`}>
      <div className="sess-chrome">
        <div className="sess-addr"><Icon name="lock" /><span className="addr-t">{addr}</span></div>
        <span className="sess-id">{s.sid}</span>
        <span className="sess-tag" title={email ? "A draft. Nothing is sent until you approve." : "A preview. Gogo hasn't visited this website."}>{email ? "Draft" : "Preview"}</span>
      </div>
      <div className="sess-view" ref={viewRef}>
        <div className="sess-prog" />
        <div className="sim-start"><div><div className="spin" />Starting session {s.sid}…</div></div>
        {email ? (
          <div className="sim-page compose">
            <div className="sim-h"><span className="ico">✉</span><div><b>{s.type === "message" ? "New message" : "New email"}</b><small>{svc?.name || "Email"} · {connected ? "sends only after you approve" : "not connected · draft only"}</small></div></div>
            <div className={`sf cf ${caret(0) ? "on" : ""}`} data-i="0"><label>To</label><div className="v"><span className="txt">{val(0)}</span><i className="caret" /></div></div>
            {s.type !== "message" && <div className={`sf cf ${caret(1) ? "on" : ""}`} data-i="1"><label>Subject</label><div className="v"><span className="txt">{val(1)}</span><i className="caret" /></div></div>}
            <div className={`sf cbody ${caret(2) ? "on" : ""}`} data-i="2" ref={bodyRef}><div className="v"><span className="txt">{val(2)}</span><i className="caret" /></div></div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}><button className="sim-go" tabIndex={-1} type="button">Send</button><span style={{ fontSize: 12, color: "#7b8090" }}>Gogo won’t press this</span></div>
          </div>
        ) : (
          <div className="sim-page">
            <div className="sim-h"><span className="ico">{k.ico}</span><div><b>{k.name}</b><small>{s.title}</small></div></div>
            <div className="sim-fields">{s.fields.map((f, i) => <div key={i} className={`sf ${caret(i) ? "on" : ""}`} data-i={i}><label>{f.label}</label><div className="v"><span className="txt">{val(i)}</span><i className="caret" /></div></div>)}</div>
            <button className="sim-go" tabIndex={-1} type="button">{k.act}</button>
          </div>
        )}
        <div className="sim-result" aria-live="polite">
          <b className="res-h">{email ? "Draft ready, not sent" : "Search ready"}</b>
          <span className="res-b">{email ? "Gogo stopped before Send. It’s waiting for your approval." : "This preview can’t load live results, so nothing was searched or booked."}</span><br />
          {email ? <a href="#" onClick={(e) => { e.preventDefault(); g.setSess({ ...v, min: true, plan: false }); setTimeout(() => { const c = document.querySelectorAll(".ap-card"); c[c.length - 1]?.scrollIntoView({ block: "center", behavior: "smooth" }); }, 120); }}>Review the draft</a>
            : <a href={s.url} target="_blank" rel="noopener noreferrer">Open live search on {host(s.url)}</a>}
        </div>
        <div className="sim-cursor" ref={curRef} aria-hidden="true" />
        <div className="sess-plan">
          <h5>Plan</h5>
          <ol className="plan-l">{plan.map((label, i) => {
            const st = i < idx ? "completed" : i === idx ? (email && i === plan.length - 1 ? "waiting" : "in_progress") : "pending";
            return <li key={i} className={st}><span className="si">{st === "completed" && <Icon name="check" />}</span>{label}</li>;
          })}</ol>
          <p style={{ fontSize: 12.5, color: "#7b8090", margin: "12px 0 0" }}>{email ? "Nothing is sent until you approve it." : "This window is a preview of the steps. Gogo doesn’t drive a live browser, so no website is visited and nothing is booked."}</p>
        </div>
      </div>
      <div className="sess-ctrls">
        <button className="sctl" type="button" aria-pressed={v.plan} onClick={() => g.setSess({ ...v, plan: !v.plan })}><Dots /> Plan</button>
        <button className="sctl round-c" type="button" aria-label="Minimise session window" onClick={() => g.setSess({ ...v, min: true, plan: false })}><Icon name="min" /></button>
        <button className="sctl round-c" type="button" aria-label="Close session window" onClick={() => g.setSess(null)}><Icon name="x" /></button>
      </div>
    </div>
  );
}


// ---------- live browser window (interactive) ----------
interface LiveView { vw?: number; vh?: number; zoom?: number; status?: string; waiting?: string; action?: string; url?: string; title?: string; log?: { id: number; label: string; status: string }[]; alive?: boolean; ended?: boolean; completed?: boolean; result?: SessionResult; resumedFrom?: string; shotAt?: number; shot?: string | null }
const shots = new Map<string, string>(); // last screenshot per session, kept while the page is open
const SPECIAL = new Set(["Enter", "Tab", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

function LiveWindow({ s }: { s: BrowserSession }) {
  const g = useGogo(); const v = g.sess!;
  const [view, setView] = useState<LiveView | null>(null);
  const [shot, setShot] = useState<string | null>(shots.get(s.sid) ?? null);
  const [addr, setAddr] = useState(""); const [editing, setEditing] = useState(false);
  const [focused, setFocused] = useState(false); const [err, setErr] = useState("");
  const [large, setLarge] = useState(false);
  const [showResults, setShowResults] = useState(true);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const zoom = view?.zoom ?? 1;
  const ZOOMS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
  const zoomBy = (d: number) => { const i = ZOOMS.findIndex((z) => z >= zoom - 0.001); const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 4 : i) + d))]; send({ type: "zoom", level: next }); };
  useEffect(() => { if (!large) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !viewRef.current?.contains(document.activeElement)) setLarge(false); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [large]);
  const since = useRef(0); const fastUntil = useRef(0); const buf = useRef(""); const bufT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheel = useRef(0); const wheelT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef(Promise.resolve()); const imgRef = useRef<HTMLImageElement>(null); const viewRef = useRef<HTMLDivElement>(null);
  const addrRef = useRef<HTMLInputElement>(null); const justFocused = useRef(false);
  // Select the whole address as soon as editing starts, before the next keystroke.
  useLayoutEffect(() => { if (editing) addrRef.current?.select(); }, [editing]);

  // New pictures go straight onto the <img> (no re-render of the window per frame); state changes re-render.
  const showShot = (src: string, at?: number) => {
    shots.set(s.sid, src); since.current = Math.max(since.current, at || 0);
    if (imgRef.current) imgRef.current.src = src; else setShot(src);
  };
  const apply = (j: LiveView) => { if (j.shot) showShot(j.shot, j.shotAt); const { shot: _x, ...rest } = j; void _x; setView((old) => ({ ...old, ...rest })); };
  useEffect(() => {
    let dead = false, timer: ReturnType<typeof setTimeout> | null = null, idle = 0, es: EventSource | null = null, fails = 0;
    // Fallback: ask for updates now and then (only if the live stream can't connect).
    const poll = async () => {
      try {
        const r = await fetch(`/api/browser/${s.sid}?since=${since.current}`, { cache: "no-store" });
        const j = (await r.json()) as LiveView; if (dead) return;
        apply(j); if (!r.ok || j.ended) return;
        idle = j.status === "working" || Date.now() < fastUntil.current ? 0 : idle + 1;
      } catch { /* retry */ }
      if (!dead) timer = setTimeout(poll, idle > 30 ? 3000 : idle > 6 ? 1200 : 300);
    };
    const connect = () => {
      if (typeof EventSource === "undefined") return poll();
      es = new EventSource(`/api/browser/${s.sid}/stream`);
      es.addEventListener("state", (m) => { fails = 0; try { apply(JSON.parse((m as MessageEvent).data)); } catch { /* skip */ } });
      es.addEventListener("frame", (m) => { fails = 0; try { const f = JSON.parse((m as MessageEvent).data) as { shot: string; at: number }; showShot(f.shot, f.at); } catch { /* skip */ } });
      es.addEventListener("end", (m) => {
        es?.close(); es = null;
        let missing = false; try { missing = !!JSON.parse((m as MessageEvent).data).missing; } catch { /* no data */ }
        setView((old) => ({ ...old, ended: true, ...(missing ? { alive: false } : {}) }));
      });
      es.onerror = () => { if (!es || dead) return; if (++fails >= 3 || es.readyState === EventSource.CLOSED) { es.close(); es = null; poll(); } };
    };
    connect();
    return () => { dead = true; es?.close(); if (timer) clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.sid]);

  // Every input is sent in order; the reply carries a fresh screenshot.
  const send = (ev: Record<string, unknown>) => {
    fastUntil.current = Date.now() + 4000; setErr("");
    queue.current = queue.current.then(async () => {
      try {
        const r = await fetch(`/api/browser/${s.sid}/input`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ev) });
        const j = await r.json(); if (!r.ok) { setErr(j.error || (j.ended ? "This browser session has ended." : "That didn't work.")); if (j.ended) setView((x) => ({ ...x, ended: true })); return; }
        apply(j);
      } catch { setErr("Couldn't reach the browser."); }
    });
  };
  const flush = () => { if (bufT.current) clearTimeout(bufT.current); bufT.current = null; if (buf.current) { send({ type: "type", text: buf.current }); buf.current = ""; } };
  const onClick = (e: React.MouseEvent<HTMLImageElement>) => {
    const img = imgRef.current; if (!img || view?.ended) return;
    const r = img.getBoundingClientRect(); const vw = view?.vw || 1024, vh = view?.vh || 660;
    // Normal size crops to fill (cover, top-left); enlarged shows the whole page centred (contain).
    const scale = large ? Math.min(r.width / vw, r.height / vh) : Math.max(r.width / vw, r.height / vh);
    const ox = large ? (r.width - vw * scale) / 2 : 0;
    const x = (e.clientX - r.left - ox) / scale, y = (e.clientY - r.top) / scale;
    if (x < 0 || x > vw || y < 0 || y > vh) return;
    flush(); send({ type: "click", x: Math.round(x), y: Math.round(y) });
    // Instant feedback where you clicked, while the page reacts.
    const vr = viewRef.current?.getBoundingClientRect();
    if (vr) { const id = Date.now(); setRipples((rs) => [...rs.slice(-3), { id, x: e.clientX - vr.left, y: e.clientY - vr.top }]); setTimeout(() => setRipples((rs) => rs.filter((r) => r.id !== id)), 500); }
    viewRef.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (view?.ended) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); flush(); send({ type: "key", key: "SelectAll" }); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+" || e.key === "-" || e.key === "0")) { e.preventDefault(); if (e.key === "0") send({ type: "zoom", level: 1 }); else zoomBy(e.key === "-" ? -1 : 1); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl+V arrives as a paste event
    if (e.key.length === 1) { e.preventDefault(); buf.current += e.key; if (bufT.current) clearTimeout(bufT.current); bufT.current = setTimeout(flush, 50); }
    else if (SPECIAL.has(e.key)) { e.preventDefault(); flush(); send({ type: "key", key: e.key }); }
  };
  const onWheel = (e: React.WheelEvent) => {
    if (view?.ended) return; wheel.current += e.deltaY;
    if (!wheelT.current) wheelT.current = setTimeout(() => { const dy = wheel.current; wheel.current = 0; wheelT.current = null; if (dy) send({ type: "scroll", dy }); }, 40);
  };
  useEffect(() => { const el = viewRef.current; if (!el) return; const stop = (e: WheelEvent) => e.preventDefault(); el.addEventListener("wheel", stop, { passive: false }); return () => el.removeEventListener("wheel", stop); }, []);

  const url = view?.url && view.url !== "about:blank" ? view.url : s.url;
  const completed = s.status === "completed" || !!view?.completed; const result = s.result || view?.result;
  const working = view?.status === "working" && !completed; const ended = view?.ended || completed;
  const resumedFrom = s.resumedFrom || view?.resumedFrom;
  // Once the session is done, every step in its plan shows as done (except ones that failed or were blocked).
  const log = (view?.log || []).map((x) => (completed && x.status === "in_progress" ? { ...x, status: "completed" } : x));
  return (<>
    {large && <div className="sess-backdrop" onClick={() => setLarge(false)} aria-hidden="true" />}
    <div className={`sess live-sess ${large ? "sess-large" : ""} ${v.plan ? "plan-open" : ""} ${view?.waiting && !ended ? "your-turn" : ""}`} role="region" aria-label={`Browser session ${s.sid}`}>
      <div className="sess-chrome">
        <button className="addr-btn" type="button" aria-label="Back" title="Back" disabled={ended} onClick={() => send({ type: "back" })}><Icon name="chev" size={14} className="flip" /></button>
        <form className="sess-addr" onSubmit={(e) => { e.preventDefault(); if (addr.trim()) send({ type: "goto", url: addr.trim() }); setEditing(false); (document.activeElement as HTMLElement)?.blur(); }}>
          <Icon name="lock" />
          <input ref={addrRef} className="addr-in" aria-label="Address" value={editing ? addr : url ? url.replace(/^https?:\/\/(www\.)?/, "") : ""} placeholder="Search or type a web address" disabled={ended}
            onFocus={() => { justFocused.current = true; setAddr(url || ""); setEditing(true); }} onMouseUp={(e) => { if (justFocused.current) { e.preventDefault(); justFocused.current = false; } }}
            onBlur={() => setEditing(false)} onChange={(e) => { justFocused.current = false; setAddr(e.target.value); }} />
        </form>
        <div className="zoom-ctl" role="group" aria-label="Page zoom">
          <button type="button" className="addr-btn" onClick={() => zoomBy(-1)} disabled={ended || zoom <= 0.5} aria-label="Zoom out" title="Zoom out (Ctrl −)">−</button>
          <button type="button" className="zoom-val" onClick={() => send({ type: "zoom", level: 1 })} disabled={ended} title="Reset zoom">{Math.round(zoom * 100)}%</button>
          <button type="button" className="addr-btn" onClick={() => zoomBy(1)} disabled={ended || zoom >= 2} aria-label="Zoom in" title="Zoom in (Ctrl +)">+</button>
        </div>
        <span className="sess-id">{s.sid}</span>
        {resumedFrom && <span className="sess-tag resumed" title={`Carries on from session ${resumedFrom}, with the same page and sign-ins`}>Resumed</span>}
        <span className={`sess-tag ${completed ? "done" : ended ? "" : "live"}`} title={completed ? "This session finished its task and the browser was closed" : "Gogo is driving a real browser"}>{completed ? "✓ Completed" : ended ? "Ended" : "Live"}</span>
        <button type="button" className="addr-btn" onClick={() => setLarge(!large)} aria-label={large ? "Make the window smaller" : "Enlarge the window"} title={large ? "Smaller (Esc)" : "Enlarge"}><Icon name={large ? "min" : "max"} size={15} /></button>
      </div>
      <div className={`sess-view live-view ${focused ? "focused" : ""}`} ref={viewRef} tabIndex={ended ? -1 : 0} onKeyDown={onKey} onWheel={onWheel}
        onPaste={(e) => { const t = e.clipboardData.getData("text"); if (t) { e.preventDefault(); flush(); send({ type: "type", text: t.slice(0, 500) }); } }}
        onFocus={() => setFocused(true)} onBlur={() => { flush(); setFocused(false); }} aria-label="Gogo's browser. Click to interact, then type.">
        <div className="sess-prog" style={{ width: working ? "70%" : "0", opacity: working ? 1 : 0 }} />
        {shot ? <img ref={imgRef} className="live-shot" src={shot} decoding="async" alt={view?.title ? `Gogo's browser showing ${view.title}` : "Gogo's browser"} onClick={onClick} draggable={false} />
          : <div className="sim-start" style={{ opacity: 1 }}><div>{ended ? "This browser session has ended." : <><div className="spin" />Starting the browser…</>}</div></div>}
        {ripples.map((r) => <span key={r.id} className="click-ripple" style={{ left: r.x, top: r.y }} aria-hidden="true" />)}
        {completed && result && showResults && <ResultPanel s={s} result={result} onHide={() => setShowResults(false)} />}
        {view?.waiting && !working && !ended ? <div className="live-action turn">✋ Your turn: {view.waiting}</div>
          : working ? <div className="live-action"><span className="dot" />{view?.action}</div>
          : completed ? (showResults && result ? null : <button type="button" className="live-action done-a" onClick={() => setShowResults(true)}>✓ Session completed · show results</button>)
          : ended ? <div className="live-action">Session ended</div>
          : err ? <div className="live-action bad">{err}</div>
          : shot && <div className="live-action hint">{focused ? "You’re in control: click, type and scroll here" : "Click the page to use it yourself"}</div>}
        <div className="sess-plan">
          <h5 className="plan-h">Plan {completed ? <span className="plan-state done">✓ Completed</span> : working ? <span className="plan-state">In progress</span> : view?.waiting ? <span className="plan-state wait">Waiting for you</span> : null}</h5>
          {log.length ? <ol className="plan-l">{log.map((x) => <li key={x.id} className={x.status}><span className="si">{x.status === "completed" ? <Icon name="check" /> : x.status === "failed" || x.status === "blocked" ? <Icon name="x" /> : null}</span>{x.label}</li>)}</ol> : <p style={{ fontSize: 13, color: "#7b8090" }}>No steps yet.</p>}
          {completed && <p className="plan-done">This session finished its task, so the browser was closed. Reply to Gogo and a new session will carry on from {result?.url ? host(result.url) : "the same page"}, with the same sign-ins.</p>}
          <p style={{ fontSize: 12.5, color: "#7b8090", margin: "12px 0 0" }}>Gogo drives a real browser here, and you can use it too. Gogo won’t type passwords or card details or press pay buttons; you can do those yourself in this window.{url && <> <a href={url} target="_blank" rel="noopener noreferrer">Open this page in a new tab</a></>}</p>
        </div>
      </div>
      <div className="sess-ctrls">
        <button className={`sctl ${completed ? "plan-complete" : ""}`} type="button" aria-pressed={v.plan} onClick={() => g.setSess({ ...v, plan: !v.plan })}>{completed ? <><Icon name="check" size={14} /> Plan · Completed</> : <><Dots /> Plan</>}</button>
        <button className="sctl round-c" type="button" aria-label="Minimise session window" onClick={() => g.setSess({ ...v, min: true, plan: false })}><Icon name="min" /></button>
        <button className="sctl round-c" type="button" aria-label="Close session window" onClick={() => g.setSess(null)}><Icon name="x" /></button>
      </div>
    </div>
  </>);
}

/** Shown in the window when a session has finished: what it found and Gogo's follow-up questions.
 *  Answering sends a chat message; Gogo then opens a new session that carries on from here. */
function ResultPanel({ s, result, onHide }: { s: BrowserSession; result: SessionResult; onHide: () => void }) {
  const g = useGogo(); const v = g.sess!;
  const [reply, setReply] = useState("");
  const busy = !!g.run;
  const answer = (text: string) => { if (!text.trim() || busy) return; g.send({ convId: v.convId, text: text.trim() }); setReply(""); };
  return (
    <div className="sess-result" role="region" aria-label="Session results">
      <div className="sr-in">
        <div className="sr-h"><span className="sr-tick"><Icon name="check" size={16} /></span><div className="grow"><b>Session {s.sid} completed</b><small>{result.title ? `${result.title} · ` : ""}{result.url ? host(result.url) : ""}</small></div>
          <button type="button" className="btn sm ghost" onClick={onHide}>View last page</button></div>
        <p className="sr-sum">{result.summary}</p>
        <div className="sr-ask">
          <div className="kind">Gogo asks</div>
          {result.questions.map((q, i) => <div key={i} className="sr-q"><span className="grow">{q}</span><button type="button" className="btn sm primary" disabled={busy} onClick={() => answer(`Yes, please. (${q})`)}>Yes</button></div>)}
          <form className="sr-reply" onSubmit={(e) => { e.preventDefault(); answer(reply); }}>
            <input className="input" value={reply} onChange={(e) => setReply(e.target.value)} placeholder={busy ? "Gogo is working…" : "Reply to Gogo…"} disabled={busy} aria-label="Reply to Gogo" maxLength={2000} />
            <button className="btn sm primary" type="submit" disabled={busy || !reply.trim()}>Send</button>
          </form>
          <small className="faint">Your reply opens a new browser session that carries on from here.</small>
        </div>
        {result.highlights.length > 0 && <><div className="kind sr-k">What I found</div><ol className="sr-list">{result.highlights.map((h, i) => (
          <li key={i}><div className="grow"><b>{h.title}</b>{h.detail && <small>{h.detail}</small>}</div>{h.url && <a className="btn sm" href={h.url} target="_blank" rel="noopener noreferrer">Open</a>}</li>))}</ol></>}
      </div>
    </div>
  );
}
