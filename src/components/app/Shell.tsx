"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useGogo } from "./store";
import { OnboardingModal, TaskModal } from "./modals";
import { Icon } from "@/components/ui/icons";
import { SessionWindow } from "@/components/chat/SessionWindow";
import { fmtDate, partsIn, rel } from "@/lib/dates";

const NAV: [string, string, string][] = [["/home", "Home", "home"], ["/chat", "Chat", "chat"], ["/projects", "Projects", "proj"], ["/tasks", "Tasks", "tasks"], ["/activity", "Activity", "act"], ["/settings", "Settings", "set"]];

function useNow(ms = 15000) { const [t, setT] = useState(() => Date.now()); useEffect(() => { const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i); }, [ms]); return t; }

function Sky() {
  const g = useGogo(); const now = useNow(60000);
  const [dark, setDark] = useState(false);
  useEffect(() => { const m = matchMedia("(prefers-color-scheme: dark)"); const f = () => setDark(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const h = partsIn(g.prefs.timezone, now).h;
  const kind = g.prefs.theme === "dark" || (g.prefs.theme === "system" && dark) ? "night" : h >= 5 && h < 8 ? "dawn" : h >= 8 && h < 17 ? "day" : "dusk";
  const clouds = [[-10, 8, 60, 26, 0], [45, 2, 55, 22, -20], [70, 30, 50, 30, -40], [5, 55, 65, 30, -10], [50, 70, 70, 35, -55], [25, 35, 40, 18, -30]];
  return <div id="sky" data-sky={kind} aria-hidden="true">{clouds.map(([x, y, w, hh, d], i) => <div key={i} className="cl" style={{ left: `${x}vw`, top: `${y}vh`, width: `${w}vw`, height: `${hh}vh`, animationDelay: `${d}s` }} />)}</div>;
}

function Clock() {
  const g = useGogo(); const now = useNow();
  const md = g.prefs.date_format === "month-first" ? fmtDate(now, g.fmt, { month: "short", day: "numeric" }) : fmtDate(now, g.fmt, { day: "numeric", month: "short" });
  return <div className="clock" aria-hidden="true">{fmtDate(now, g.fmt, { weekday: "short" })}<br />{md}<br />{fmtDate(now, g.fmt, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase()}</div>;
}

function SearchPop({ onClose }: { onClose: () => void }) {
  const g = useGogo(); const [q, setQ] = useState(""); const s = q.trim().toLowerCase();
  const convs = g.conversations.slice().sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const cs = s ? convs.filter((c) => c.title.toLowerCase().includes(s)) : convs.slice(0, 8);
  const ts = s ? g.tasks.filter((t) => (t.title + " " + t.description).toLowerCase().includes(s)).slice(0, 8) : [];
  const ps = s ? g.projects.filter((p) => (p.name + " " + p.purpose).toLowerCase().includes(s)) : [];
  return (
    <div className="pop search-pop" role="dialog" aria-label="Search">
      <input autoFocus placeholder="Search conversations, tasks and projects" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" onKeyDown={(e) => e.key === "Escape" && onClose()} />
      <div style={{ marginTop: 8 }}>
        {!s && <Link className="sres" href="/chat" onClick={onClose}><Icon name="plus" /><div className="grow"><b>New conversation</b></div></Link>}
        {cs.length > 0 && <h6>{s ? "Conversations" : "Recent conversations"}</h6>}
        {cs.map((c) => <Link key={c.id} className="sres" href={`/chat/${c.id}`} onClick={onClose}><Icon name="chat" /><div className="grow"><b>{c.title}</b><small>{rel(c.updated_at, g.fmt)}</small></div></Link>)}
        {ts.length > 0 && <h6>Tasks</h6>}
        {ts.map((t) => <button key={t.id} className="sres" style={{ width: "100%", textAlign: "left" }} onClick={() => { onClose(); g.openModal(<TaskModal task={t} />); }}><Icon name="tasks" /><div className="grow"><b>{t.title}</b><small>{t.status === "done" ? "Done" : t.due_at ? rel(t.due_at, g.fmt) : "Task"}</small></div></button>)}
        {ps.length > 0 && <h6>Projects</h6>}
        {ps.map((p) => <Link key={p.id} className="sres" href={`/projects/${p.id}`} onClick={onClose}><Icon name="proj" /><div className="grow"><b>{p.name}</b><small>Project</small></div></Link>)}
        {s && !cs.length && !ts.length && !ps.length && <div className="empty-mini" style={{ padding: "8px 10px" }}>Nothing matches “{q}”.</div>}
      </div>
    </div>
  );
}

function AccountMenu({ onClose }: { onClose: () => void }) {
  const g = useGogo(); const router = useRouter(); const [showN, setShowN] = useState(false);
  const ns = g.notifications.slice().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 40);
  const unread = ns.filter((n) => !n.read);
  if (showN) return (
    <div className="pop" style={{ top: 70, right: 12 }} role="dialog" aria-label="Notifications">
      <div style={{ display: "flex", alignItems: "center", padding: "6px 10px" }}><b style={{ flex: 1 }}>Notifications</b>{unread.length > 0 && <button className="btn ghost sm" onClick={() => unread.forEach((n) => g.update("notifications", n.id, { read: true }))}>Mark all read</button>}</div>
      {ns.length ? ns.map((n) => <button key={n.id} className={`ni ${n.read ? "" : "unread"}`} onClick={() => { if (!n.read) g.update("notifications", n.id, { read: true }); onClose(); if (n.link) router.push(n.link); }}><b>{n.title}</b>{n.body && <div className="small muted">{n.body}</div>}<div className="small faint">{rel(n.created_at, g.fmt)}</div></button>)
        : <div className="empty-mini" style={{ padding: 10 }}>No notifications yet.</div>}
    </div>);
  return (
    <div className="pop" style={{ top: 70, right: 12, width: 260 }} role="menu">
      <div style={{ padding: "8px 12px 10px" }}><b>{g.profile.full_name || g.prefs.preferred_name || "You"}</b><div className="small faint">{g.email}</div></div>
      <button className="menu-i" onClick={() => setShowN(true)}><Icon name="bell" /> Notifications{unread.length > 0 && <span className="pill bad" style={{ marginLeft: "auto" }}>{unread.length}</span>}</button>
      {NAV.map(([h, l, i]) => <Link key={h} className="menu-i" href={h} onClick={onClose}><Icon name={i} /> {l}</Link>)}
      <form action="/auth/signout" method="post"><button className="menu-i"><Icon name="out" /> Sign out</button></form>
    </div>);
}

export function Shell({ children }: { children: ReactNode }) {
  const g = useGogo(); const path = usePathname();
  const [pop, setPop] = useState<"search" | "menu" | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { try { setCollapsed(localStorage.getItem("gogo-nav") === "collapsed"); } catch { /* ignore */ } }, []);
  useEffect(() => { setPop(null); }, [path]);
  useEffect(() => { if (g.loaded && !g.prefs.onboarded) g.openModal(<OnboardingModal />); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.loaded]);
  useEffect(() => { if (!path.startsWith("/chat") && g.sess) g.setSess(null); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  useEffect(() => { if (!pop) return; const f = (e: MouseEvent) => { const t = e.target as HTMLElement; if (!t.closest(".pop") && !t.closest("[data-pop]")) setPop(null); }; const k = (e: KeyboardEvent) => { if (e.key !== "Escape") return; const cur = pop; setPop(null); (document.querySelector(`[data-pop="${cur}"]`) as HTMLElement | null)?.focus(); }; addEventListener("mousedown", f); addEventListener("keydown", k); return () => { removeEventListener("mousedown", f); removeEventListener("keydown", k); }; }, [pop]);

  const chat = path.startsWith("/chat");
  const pend = g.approvals.filter((a) => a.state === "awaiting").length;
  const unread = g.notifications.filter((n) => !n.read).length;
  const on = (h: string) => path === h || path.startsWith(h + "/");
  const avatar = g.profile.avatar_url;
  return (
    <div className={chat ? "chat-on" : ""} style={{ height: "100%" }}>
      <Sky />
      <div id="app">
        <header className="topbar">
          <Link className={`round glass ${pend ? "dot-on" : ""}`} href="/home" aria-label={`Home${pend ? `, ${pend} waiting for you` : ""}`} title="Home"><Icon name="home" /></Link>
          <nav className="tabs-top glass" aria-label="Main"><Link href="/chat" className={chat ? "on" : ""} aria-current={chat ? "page" : undefined}>Chat</Link><Link href="/projects" className={on("/projects") ? "on" : ""} aria-current={on("/projects") ? "page" : undefined}>Projects</Link></nav>
          <div className="top-right">
            <button className="search-pill glass" data-pop="search" aria-haspopup="dialog" aria-expanded={pop === "search"} onClick={() => setPop(pop === "search" ? null : "search")} aria-label="Search"><Icon name="search" /><span>Search</span></button>
            <button className="avatar-btn" data-pop="menu" aria-haspopup="menu" aria-expanded={pop === "menu"} onClick={() => setPop(pop ? null : "menu")} aria-label={`Account menu${unread ? `, ${unread} unread notifications` : ""}`}>
              {avatar ? <img src={avatar} alt="" /> : <span style={{ display: "grid", placeItems: "center", width: "100%", height: "100%", borderRadius: "50%", background: "var(--gold)", color: "#fff", fontWeight: 600 }}>{(g.profile.full_name || g.email || "?")[0].toUpperCase()}</span>}
              {unread > 0 && <span className="dot" />}
            </button>
          </div>
        </header>
        <nav className={`side-nav glass ${collapsed ? "collapsed" : ""}`} aria-label="Sections">
          {NAV.map(([h, l, i]) => <Link key={h} href={h} className={on(h) ? "on" : ""} aria-label={l} aria-current={on(h) ? "page" : undefined}><Icon name={i} /><span className="tip">{l}</span>{h === "/home" && pend > 0 && <span style={{ position: "absolute", top: 6, right: 6, width: 8, height: 8, borderRadius: "50%", background: "var(--terra)" }} />}</Link>)}
          <button className="collapse" onClick={() => { const c = !collapsed; setCollapsed(c); try { localStorage.setItem("gogo-nav", c ? "collapsed" : "open"); } catch { /* ignore */ } }} aria-label={collapsed ? "Show navigation" : "Hide navigation"} aria-expanded={!collapsed} title={collapsed ? "Show navigation" : "Hide navigation"}><Icon name="side" size={18} /></button>
        </nav>
        {chat && <Clock />}
        <main id="main" className={chat ? "chat-main" : ""} style={{ overflow: chat ? "hidden" : "auto" }}>{children}</main>
        <nav className="bottom-tabs glass" aria-label="Sections">{NAV.map(([h, l, i]) => <Link key={h} href={h} className={on(h) ? "on" : ""} aria-current={on(h) ? "page" : undefined}><Icon name={i} />{l}</Link>)}</nav>
      </div>
      {chat && <SessionWindow />}
      {pop === "search" && <SearchPop onClose={() => setPop(null)} />}
      {pop === "menu" && <AccountMenu onClose={() => setPop(null)} />}
    </div>
  );
}
