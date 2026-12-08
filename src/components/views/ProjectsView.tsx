"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useGogo } from "@/components/app/store";
import { Check, Empty, Pill } from "@/components/ui/bits";
import { Icon } from "@/components/ui/icons";
import { useConfirm } from "@/components/ui/Modal";
import { ProjectModal, TaskModal } from "@/components/app/modals";
import { Composer } from "@/components/chat/Composer";
import { fmtDay, fmtFull, rel } from "@/lib/dates";
import type { Project } from "@/lib/types";
import { completeTask } from "./shared";

const statusPill = (p: Project) => <Pill s={p.status === "done" ? "completed" : p.status === "on hold" ? "blocked" : "in_progress"}>{p.status === "done" ? "Done" : p.status === "on hold" ? "On hold" : "Active"}</Pill>;

export function ProjectsView() {
  const g = useGogo(); const [arch, setArch] = useState(false);
  const ps = g.projects.filter((p) => p.archived === arch).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  return (
    <div className="view">
      <div className="page-h"><div><h1>Projects</h1><p>Give longer-running work its own space, with its own conversations, files and decisions.</p></div><button className="btn primary" onClick={() => g.openModal(<ProjectModal />)}><Icon name="plus" /> New project</button></div>
      <div className="tabs" role="tablist"><button className={arch ? "" : "on"} onClick={() => setArch(false)}>Active</button><button className={arch ? "on" : ""} onClick={() => setArch(true)}>Archived</button></div>
      {ps.length ? <div className="grid projgrid">{ps.map((p) => {
        const nt = g.tasks.filter((t) => t.project_id === p.id && t.status !== "done").length, nc = g.conversations.filter((c) => c.project_id === p.id).length, nf = g.project_files.filter((f) => f.project_id === p.id).length;
        return <Link key={p.id} className="card proj" href={`/projects/${p.id}`}><div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "start" }}><h3>{p.name}</h3>{statusPill(p)}</div>{p.purpose && <div className="muted small">{p.purpose.slice(0, 120)}</div>}{p.next_step && <div className="small">Next: {p.next_step.slice(0, 80)}</div>}<div className="meta"><span>{nc} conversation{nc === 1 ? "" : "s"}</span><span>{nt} open task{nt === 1 ? "" : "s"}</span><span>{nf} file{nf === 1 ? "" : "s"}</span></div></Link>;
      })}</div> : arch ? <Empty title="No archived projects" body="Archive a project when it’s finished to keep this list tidy." />
        : <Empty title="Start your first project" body="Family travel, business development, a house move, an event — anything that will take more than one conversation." action={<button className="btn primary" onClick={() => g.openModal(<ProjectModal />)}><Icon name="plus" /> New project</button>} />}
    </div>
  );
}

export function ProjectView({ id }: { id: string }) {
  const g = useGogo(); const router = useRouter(); const confirm = useConfirm();
  const file = useRef<HTMLInputElement>(null); const [uploading, setUploading] = useState(false);
  const [ms, setMs] = useState(""); const [dec, setDec] = useState("");
  const p = g.projects.find((x) => x.id === id);
  if (!p) return <div className="view">{g.loaded ? <Empty title="Project not found" body="It may have been deleted." action={<Link className="btn" href="/projects">Back to projects</Link>} /> : <div className="faint">Loading…</div>}</div>;
  const convs = g.conversations.filter((c) => c.project_id === p.id).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const tasks = g.tasks.filter((t) => t.project_id === p.id).sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || (a.due_at ? Date.parse(a.due_at) : 9e15) - (b.due_at ? Date.parse(b.due_at) : 9e15));
  const files = g.project_files.filter((f) => f.project_id === p.id);
  const pend = g.approvals.filter((a) => a.project_id === p.id && a.state === "awaiting");

  const upload = async (list: FileList | null) => {
    setUploading(true);
    for (const f of Array.from(list || [])) {
      const fd = new FormData(); fd.append("file", f); fd.append("projectId", p.id);
      const r = await fetch("/api/files", { method: "POST", body: fd }); const j = await r.json().catch(() => ({}));
      if (!r.ok) g.toast(`${f.name}: ${j.error || "upload failed"}`); else { g.drop("project_files", j.id); g.insertLocal("project_files", j); g.toast(`${f.name} added`); }
    }
    setUploading(false);
  };
  return (
    <div className="view">
      <Link href="/projects" className="small" style={{ textDecoration: "none" }}>← Projects</Link>
      <div className="page-h" style={{ marginTop: 8 }}><div><h1>{p.name}</h1>{p.purpose && <p>{p.purpose}</p>}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="btn" onClick={() => g.openModal(<ProjectModal project={p} />)}><Icon name="edit" /> Edit</button>
          <button className="btn" onClick={async () => { await g.update("projects", p.id, { archived: !p.archived }); g.toast(p.archived ? "Project restored" : "Project archived"); }}>{p.archived ? "Restore" : "Archive"}</button>
          <button className="btn danger" onClick={() => confirm("Delete this project?", `“${p.name}”, its files, milestones and decisions will be deleted. Its conversations and tasks are kept but unlinked.`, "Delete project", async () => {
            for (const f of files) { await fetch(`/api/files?id=${f.id}`, { method: "DELETE" }); g.drop("project_files", f.id); }
            if (await g.remove("projects", p.id)) { await g.log({ kind: "project", title: "Project deleted: " + p.name, status: "completed", category: "Projects" }); router.push("/projects"); }
          })}><Icon name="trash" /> Delete</button></div></div>
      <div className="ws"><div>
        <Composer placeholder={`Ask Gogo about ${p.name}…`} onSend={(text, attachments) => { g.send({ convId: null, projectId: p.id, text, attachments }); router.push(`/chat?project=${p.id}`); }} />
        <div className="small faint" style={{ margin: "6px 4px 0" }}>Conversations here use this project’s files and decisions, and nothing from your other projects.</div>
        <div className="section-h"><h2>Conversations</h2></div>
        <div className="card">{convs.length ? <div className="rows">{convs.map((c) => <Link key={c.id} className="rowi" href={`/chat/${c.id}`}><div className="grow"><b>{c.title}</b></div><span className="when">{rel(c.updated_at, g.fmt)}</span></Link>)}</div> : <div className="empty-mini">No conversations yet. Ask Gogo something above to start one.</div>}</div>
        <div className="section-h"><h2>Tasks</h2><button className="btn sm" onClick={() => g.openModal(<TaskModal projectId={p.id} />)}><Icon name="plus" /> Add task</button></div>
        <div className="card">{tasks.length ? <ul className="plist">{tasks.map((t) => <li key={t.id}><Check done={t.status === "done"} onClick={() => t.status === "done" ? g.update("tasks", t.id, { status: "open", completed_at: null }) : completeTask(g, t.id)} /><div className="t"><b style={t.status === "done" ? { textDecoration: "line-through", color: "var(--ink-3)" } : undefined}>{t.title}</b><small>{t.due_at ? fmtFull(t.due_at, g.fmt) : "No date"}</small></div><button className="icon-btn" onClick={() => g.openModal(<TaskModal task={t} />)} aria-label={`Edit ${t.title}`}><Icon name="edit" /></button></li>)}</ul> : <div className="empty-mini">No tasks linked to this project.</div>}</div>
        <div className="section-h"><h2>Files</h2><button className="btn sm" disabled={uploading} onClick={() => file.current?.click()}><Icon name="file" /> {uploading ? "Uploading…" : "Upload"}</button><input ref={file} type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ""; }} /></div>
        <div className="card">{files.length ? <div className="rows">{files.map((f) => <div key={f.id} className="rowi"><Icon name="file" size={18} /><div className="grow"><b><a href={`/api/files?id=${f.id}`}>{f.name}</a></b><div className="small muted">{Math.max(1, Math.round(f.size_bytes / 1024))} KB · {f.extracted_text ? "Gogo can read this" : "Stored; Gogo can’t read its contents"}</div></div><button className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => confirm("Remove this file?", `“${f.name}” will be deleted from the project.`, "Remove file", async () => { const r = await fetch(`/api/files?id=${f.id}`, { method: "DELETE" }); if (r.ok) { g.drop("project_files", f.id); g.toast("File removed"); } else g.toast("Couldn't remove the file"); })}><Icon name="trash" /></button></div>)}</div> : <div className="empty-mini">Upload notes, spreadsheets as CSV, PDFs or images. Gogo can read text, CSV, JSON and PDF files.</div>}</div>
      </div><aside>
        <div className="card"><h3>Status</h3><div style={{ display: "flex", gap: 8, alignItems: "center" }}>{statusPill(p)}<select className="input" style={{ width: "auto" }} value={p.status} onChange={(e) => g.update("projects", p.id, { status: e.target.value as Project["status"] })} aria-label="Project status">{["active", "on hold", "done"].map((s) => <option key={s}>{s}</option>)}</select></div>{p.next_step && <p className="small" style={{ margin: "10px 0 0" }}>Next: {p.next_step}</p>}</div>
        {pend.length > 0 && <div className="card"><h3>Pending approvals</h3>{pend.map((a) => <Link key={a.id} className="rowi" href={a.conversation_id ? `/chat/${a.conversation_id}` : "/activity"}><div className="grow"><b>{a.title}</b></div><Pill s="awaiting_approval" /></Link>)}</div>}
        <div className="card"><h3>Milestones</h3>{p.milestones.length ? <ul className="plist">{p.milestones.map((m) => <li key={m.id}><Check done={m.done} onClick={() => g.update("projects", p.id, { milestones: p.milestones.map((x) => (x.id === m.id ? { ...x, done: !x.done } : x)) })} /><div className="t"><b style={m.done ? { textDecoration: "line-through", color: "var(--ink-3)" } : undefined}>{m.text}</b>{m.due && <small>{fmtDay(m.due, g.fmt)}</small>}</div><button className="icon-btn" style={{ width: 26, height: 26 }} aria-label="Remove milestone" onClick={() => g.update("projects", p.id, { milestones: p.milestones.filter((x) => x.id !== m.id) })}><Icon name="x" /></button></li>)}</ul> : <div className="empty-mini">No milestones yet.</div>}
          <form style={{ display: "flex", gap: 6, marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); if (!ms.trim()) return; g.update("projects", p.id, { milestones: [...p.milestones, { id: crypto.randomUUID(), text: ms.trim(), due: null, done: false }] }); setMs(""); }}><input className="input" value={ms} onChange={(e) => setMs(e.target.value)} placeholder="Add a milestone" aria-label="New milestone" /><button className="btn sm">Add</button></form></div>
        <div className="card"><h3>Decisions</h3>{p.decisions.length ? <ul className="plist">{p.decisions.map((d) => <li key={d.id}><div className="t">{d.text}<small>{fmtDay(d.at, g.fmt)}</small></div><button className="icon-btn" style={{ width: 26, height: 26 }} aria-label="Remove decision" onClick={() => g.update("projects", p.id, { decisions: p.decisions.filter((x) => x.id !== d.id) })}><Icon name="x" /></button></li>)}</ul> : <div className="empty-mini">Important decisions and confirmed facts go here.</div>}
          <form style={{ display: "flex", gap: 6, marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); if (!dec.trim()) return; g.update("projects", p.id, { decisions: [...p.decisions, { id: crypto.randomUUID(), text: dec.trim(), at: new Date().toISOString() }] }); setDec(""); }}><input className="input" value={dec} onChange={(e) => setDec(e.target.value)} placeholder="Record a decision" aria-label="New decision" /><button className="btn sm">Add</button></form></div>
      </aside></div>
    </div>
  );
}
