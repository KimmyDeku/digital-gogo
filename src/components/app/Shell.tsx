"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useGogo } from "./store";
import { OnboardingModal, TaskModal } from "./modals";
import { Icon } from "@/components/ui/icons";
import { SessionWindow } from "@/components/chat/SessionWindow";
import { Recents } from "@/components/chat/Recents";
import { fmtDate, partsIn, rel } from "@/lib/dates";

const NAV: [string, string, string][] = [["/chat", "Chat", "chat"], ["/projects", "Projects", "proj"], ["/tasks", "Tasks", "tasks"], ["/activity", "Activity", "act"], ["/settings", "Settings", "set"]];

/** Current time, refreshed exactly when the minute changes (and when the tab becomes visible again). */
export function useNow() {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => { setT(Date.now()); timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50); };
    tick();
    const vis = () => { if (document.visibilityState === "visible") setT(Date.now()); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return t;
}
/** Wallpaper for the time of day: morning light, afternoon sunset, evening and night dark. */
export function skyFor(hour: number, dark: boolean) { return dark ? "night" : hour >= 5 && hour < 12 ? "day" : hour >= 12 && hour < 18 ? "dusk" : "night"; }

function Sky() {
  const g = useGogo(); const now = useNow();
  const [dark, setDark] = useState(false); const [mounted, setMounted] = useState(false); useEffect(() => setMounted(true), []);
  useEffect(() => { const m = matchMedia("(prefers-color-scheme: dark)"); const f = () => setDark(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const h = partsIn(g.prefs.timezone, now).h;
  const kind = mounted ? skyFor(h, g.prefs.theme === "dark" || (g.prefs.theme === "system" && dark)) : "day";
  const clouds = [[-10, 8, 60, 26, 0], [45, 2, 55, 22, -20], [70, 30, 50, 30, -40], [5, 55, 65, 30, -10], [50, 70, 70, 35, -55], [25, 35, 40, 18, -30]];
  return <div id="sky" data-sky={kind} aria-hidden="true">{clouds.map(([x, y, w, hh, d], i) => <div key={i} className="cl" style={{ left: `${x}vw`, top: `${y}vh`, width: `${w}vw`, height: `${hh}vh`, animationDelay: `${d}s` }} />)}</div>;
}

function Clock() {
  const g = useGogo(); const now = useNow();
  // Always show this device's clock: render only in the browser, never from the server's time.
  const [mounted, setMounted] = useState(false); useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="clock" aria-hidden="true" />;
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

function AccountMenu({ onClose, notif }: { onClose: () => void; notif: boolean }) {
  const g = useGogo(); const router = useRouter(); const [showN, setShowN] = useState(notif);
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
  const [pop, setPop] = useState<"search" | "menu" | "notif" | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const router = useRouter();
  // Recents: a panel beside the chat on wide screens (open unless you hid it), a drawer on smaller ones.
  const [wide, setWide] = useState(true); const [recents, setRecents] = useState(true); const [drawer, setDrawer] = useState(false);
  useEffect(() => { try { setRecents(localStorage.getItem("gogo-recents") !== "closed"); } catch { /* ignore */ } const m = matchMedia("(min-width: 1180px)"); const f = () => setWide(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const showRecents = (open: boolean) => { if (wide) { setRecents(open); try { localStorage.setItem("gogo-recents", open ? "open" : "closed"); } catch { /* ignore */ } } else setDrawer(open); };
  const toggleRecents = () => { if (!path.startsWith("/chat")) { router.push("/chat"); showRecents(true); return; } showRecents(wide ? !recents : !drawer); };
  useEffect(() => { const f = () => toggleRecents(); addEventListener("gogo-recents", f); return () => removeEventListener("gogo-recents", f); });
  useEffect(() => { setDrawer(false); }, [path]);
  useEffect(() => { try { setCollapsed(localStorage.getItem("gogo-nav") === "collapsed"); } catch { /* ignore */ } }, []);
  useEffect(() => { setPop(null); }, [path]);
  useEffect(() => { if (g.loaded && !g.prefs.onboarded) g.openModal(<OnboardingModal />); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.loaded]);
  useEffect(() => { if (!path.startsWith("/chat") && g.sess) g.setSess(null); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  useEffect(() => { if (!pop) return; const f = (e: MouseEvent) => { const t = e.target as HTMLElement; if (!t.closest(".pop") && !t.closest("[data-pop]")) setPop(null); }; addEventListener("mousedown", f); return () => removeEventListener("mousedown", f); }, [pop]);

  const chat = path.startsWith("/chat");
  const convId = path.match(/^\/chat\/([^/?#]+)/)?.[1] || null;
  const pend = g.approvals.filter((a) => a.state === "awaiting").length;
  const unread = g.notifications.filter((n) => !n.read).length;
  const on = (h: string) => path === h || path.startsWith(h + "/");
  const avatar = g.profile.avatar_url;
  return (
    <div className={`${chat ? "chat-on" : ""} ${chat && wide && recents ? "recents-on" : ""}`} style={{ height: "100%" }}>
      <Sky />
      <div id="app">
        <header className="topbar">
          <button className={`round glass ${pend ? "dot-on" : ""} ${chat && (wide ? recents : drawer) ? "on" : ""}`} onClick={toggleRecents} aria-label={`Recent conversations${pend ? `, ${pend} waiting for you` : ""}`} aria-pressed={chat && (wide ? recents : drawer)} title="Recents"><Icon name="history" /></button>
          <nav className="tabs-top glass" aria-label="Main"><Link href="/chat" className={chat ? "on" : ""}>Chat</Link><Link href="/projects" className={on("/projects") ? "on" : ""}>Projects</Link></nav>
          <div className="top-right">
            <button className="search-pill glass" data-pop onClick={() => setPop(pop === "search" ? null : "search")} aria-label="Search"><Icon name="search" /><span>Search</span></button>
            <button className="avatar-btn" data-pop onClick={() => setPop(pop ? null : "menu")} aria-label={`Account menu${unread ? `, ${unread} unread notifications` : ""}`}>
              {avatar ? <img src={avatar} alt="" /> : <span style={{ display: "grid", placeItems: "center", width: "100%", height: "100%", borderRadius: "50%", background: "var(--gold)", color: "#fff", fontWeight: 600 }}>{(g.profile.full_name || g.email || "?")[0].toUpperCase()}</span>}
              {unread > 0 && <span className="dot" />}
            </button>
          </div>
        </header>
        <nav className={`side-nav glass ${collapsed ? "collapsed" : ""}`} aria-label="Sections">
          {NAV.map(([h, l, i]) => <Link key={h} href={h} className={on(h) ? "on" : ""} aria-label={l}><Icon name={i} /><span className="tip">{l}</span>{h === "/chat" && pend > 0 && <span style={{ position: "absolute", top: 6, right: 6, width: 8, height: 8, borderRadius: "50%", background: "var(--terra)" }} />}</Link>)}
          <button className="collapse" onClick={() => { const c = !collapsed; setCollapsed(c); try { localStorage.setItem("gogo-nav", c ? "collapsed" : "open"); } catch { /* ignore */ } }} aria-label={collapsed ? "Show navigation" : "Hide navigation"}><Icon name="side" size={18} /></button>
        </nav>
        {chat && <Clock />}
        <main id="main" className={chat ? "chat-main" : ""} style={{ overflow: chat ? "hidden" : "auto" }}>{children}</main>
        <nav className="bottom-tabs glass" aria-label="Sections">{NAV.slice(0, 5).map(([h, l, i]) => <Link key={h} href={h} className={on(h) ? "on" : ""}><Icon name={i} />{l}</Link>)}</nav>
      </div>
      {chat && wide && recents && <Recents current={convId} onClose={() => showRecents(false)} />}
      {chat && !wide && drawer && <div className="rec-drawer" role="dialog" aria-label="Recent conversations"><Recents drawer current={convId} onPick={() => setDrawer(false)} onClose={() => setDrawer(false)} /><div className="scrim" onClick={() => setDrawer(false)} /></div>}
      {chat && <SessionWindow />}
      {pop === "search" && <SearchPop onClose={() => setPop(null)} />}
      {(pop === "menu" || pop === "notif") && <AccountMenu onClose={() => setPop(null)} notif={pop === "notif"} />}
    </div>
  );
}
