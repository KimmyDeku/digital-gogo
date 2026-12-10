"use client";
// Recents: every past conversation, newest first, grouped by when it was last active.
// Shown as a panel beside the chat on wide screens and as a slide-in drawer on smaller ones.
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useGogo } from "@/components/app/store";
import { Icon } from "@/components/ui/icons";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { fmtDate, fmtTime, startOfDayIn, DAY } from "@/lib/dates";
import type { Conversation } from "@/lib/types";

export function Recents({ current, onPick, onClose, drawer }: { current: string | null; onPick?: () => void; onClose: () => void; drawer?: boolean }) {
  const g = useGogo(); const router = useRouter(); const confirm = useConfirm();
  const [q, setQ] = useState("");
  const tz = g.fmt.timezone;
  const groups = useMemo(() => {
    const today = startOfDayIn(tz);
    const label = (c: Conversation) => {
      const t = Date.parse(c.updated_at);
      if (t >= today) return "Today";
      if (t >= today - DAY) return "Yesterday";
      if (t >= today - 7 * DAY) return "Previous 7 days";
      if (t >= today - 30 * DAY) return "Previous 30 days";
      return fmtDate(c.updated_at, g.fmt, { month: "long", year: "numeric" });
    };
    const needle = q.trim().toLowerCase();
    const list = g.conversations
      .filter((c) => !needle || c.title.toLowerCase().includes(needle) || (g.projects.find((p) => p.id === c.project_id)?.name || "").toLowerCase().includes(needle))
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
    const out: { name: string; items: Conversation[] }[] = [];
    for (const c of list) { const n = label(c); const last = out[out.length - 1]; if (last && last.name === n) last.items.push(c); else out.push({ name: n, items: [c] }); }
    return out;
  }, [g.conversations, g.projects, q, tz, g.fmt]);
  const when = (c: Conversation) => { const t = Date.parse(c.updated_at); const today = startOfDayIn(tz); return t >= today ? fmtTime(c.updated_at, g.fmt) : t >= today - 7 * DAY ? fmtDate(c.updated_at, g.fmt, { weekday: "short" }) : fmtDate(c.updated_at, g.fmt, { day: "numeric", month: "short" }); };
  const rename = (c: Conversation) => g.openModal(<Modal title="Rename conversation" submit="Save" onSubmit={async (fd) => { const t = String(fd.get("t") || "").trim(); if (!t) return false; await g.update("conversations", c.id, { title: t.slice(0, 120) }); }}><div className="field"><label htmlFor="m-rt">Title</label><input className="input" id="m-rt" name="t" defaultValue={c.title} required /></div></Modal>);
  const remove = (c: Conversation) => confirm("Delete this conversation?", `“${c.title}” and its messages will be erased. Tasks, approvals and activity it created are kept.`, "Delete conversation", async () => { await g.remove("conversations", c.id); if (c.id === current) router.push("/chat"); });
  const total = g.conversations.length;

  return (
    <aside className={`recents glass ${drawer ? "as-drawer" : ""}`} aria-label="Recent conversations">
      <div className="rec-h">
        <Icon name="history" size={17} /><h2 className="grow">Recents</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Hide recents" title="Hide recents"><Icon name={drawer ? "x" : "side"} size={17} /></button>
      </div>
      <Link className="btn primary wide rec-new" href="/chat" onClick={onPick}><Icon name="plus" /> New conversation</Link>
      {total > 0 && <div className="rec-search"><Icon name="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search conversations" aria-label="Search conversations" /></div>}
      <div className="rec-list">
        {!g.loaded ? <div className="empty-mini">Loading…</div>
          : !total ? <div className="empty-mini">Your conversations will be saved here, so you can come back to them any time.</div>
          : !groups.length ? <div className="empty-mini">No conversations match “{q}”.</div>
          : groups.map((grp) => (
            <section key={grp.name} className="rec-g"><h3>{grp.name}</h3>
              {grp.items.map((c) => {
                const proj = c.project_id ? g.projects.find((p) => p.id === c.project_id)?.name || "Project" : "";
                const live = g.run?.convId === c.id;
                return (
                  <div key={c.id} className={`rec-item ${c.id === current ? "on" : ""}`}>
                    <Link href={`/chat/${c.id}`} onClick={onPick} className="rec-link" aria-current={c.id === current ? "page" : undefined}>
                      <span className="rec-t">{live && <span className="rec-live" title="Gogo is working on this" />}{c.title}</span>
                      <small>{proj && <><Icon name="proj" size={12} /> {proj} · </>}{when(c)}</small>
                    </Link>
                    <span className="rec-acts">
                      <button className="icon-btn" onClick={() => rename(c)} aria-label={`Rename “${c.title}”`} title="Rename"><Icon name="edit" size={14} /></button>
                      <button className="icon-btn" onClick={() => remove(c)} aria-label={`Delete “${c.title}”`} title="Delete"><Icon name="trash" size={14} /></button>
                    </span>
                  </div>);
              })}
            </section>))}
      </div>
      {total > 0 && <div className="rec-foot">{total} conversation{total === 1 ? "" : "s"} saved</div>}
    </aside>
  );
}
