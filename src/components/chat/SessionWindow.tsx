"use client";
// Visible session window. It shows, step by step, exactly what Gogo set up from the user's request.
// Website sessions are PREVIEWS (no website is visited); email sessions are drafts that stop before Send.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BrowserSession } from "@/lib/types";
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
  return <div id="session-root"><Window key={v.session.sid} s={v.session} animate={v.animate} /></div>;
}

function SessionPill() {
  const g = useGogo(); const v = g.sess!;
  return <button className="sess-pill" onClick={() => g.setSess({ ...v, min: false })}><span>{v.session.sid}</span><span style={{ opacity: .75 }}>{v.session.kind === "email" ? "Draft ready · not sent" : "Ready · preview"}</span></button>;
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
