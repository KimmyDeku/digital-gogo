"use client";
// Client data layer. Loads the signed-in user's data, keeps it live with Supabase Realtime,
// and owns the streaming agent run. All reads and writes go through RLS (or authenticated API routes).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Activity, ActivityStatus, Approval, Automation, BrowserSession, ConnectedService, Conversation, Memory, Message, Notification, Prefs, Profile, Project, ProjectFile, Ref, RunStep, Task } from "@/lib/types";
import type { Fmt } from "@/lib/dates";

type Row = { id: string };
export interface Tables {
  conversations: Conversation[]; projects: Project[]; tasks: Task[]; automations: Automation[]; approvals: Approval[];
  activity_logs: Activity[]; notifications: Notification[]; memories: Memory[]; connected_services: ConnectedService[]; project_files: ProjectFile[];
}
export type TableName = keyof Tables;
const TABLES: TableName[] = ["conversations", "projects", "tasks", "automations", "approvals", "activity_logs", "notifications", "memories", "connected_services", "project_files"];
const REF_TABLE: Partial<Record<Ref["kind"], TableName>> = { task: "tasks", approval: "approvals", automation: "automations", project: "projects" };
const LIMITS: Partial<Record<TableName, number>> = { activity_logs: 300, notifications: 60, conversations: 300 };

export interface LiveRun {
  convId: string | null; projectId: string | null; userText: string; attachmentNames: string[];
  steps: RunStep[]; text: string; refs: Ref[]; sessions: BrowserSession[]; sources: { title: string; url: string }[];
  error: string | null; reading: boolean;
}
export interface SessView { session: BrowserSession; animate: boolean; min: boolean; plan: boolean; convId: string | null }
export interface OutAttachment { name: string; kind: "image" | "text" | "pdf" | "file"; mediaType?: string; data?: string; text?: string }
export interface Integrations { local: boolean; browser: string | null; google: string | null; microsoft: string | null; webSearch: boolean; emailNotifications: boolean; ai: string | null }

interface Store extends Tables {
  userId: string; email: string; profile: Profile; prefs: Prefs; fmt: Fmt; loaded: boolean; integrations: Integrations | null;
  messages: Record<string, Message[]>; loadMessages(convId: string): Promise<void>;
  insert<T extends TableName>(t: T, row: Partial<Tables[T][number]>): Promise<Tables[T][number] | null>;
  update<T extends TableName>(t: T, id: string, patch: Partial<Tables[T][number]>): Promise<boolean>;
  remove(t: TableName, id: string): Promise<boolean>;
  drop(t: TableName, id: string): void;
  insertLocal(t: TableName, row: { id: string }): void;
  refresh(t: TableName, id?: string): Promise<void>;
  savePrefs(p: Partial<Prefs>): Promise<void>; saveProfile(p: Partial<Profile>): Promise<void>;
  log(a: { kind: string; title: string; status: ActivityStatus; category?: string; outcome?: string; conversation_id?: string | null; task_id?: string | null; project_id?: string | null }): Promise<void>;
  toast(msg: string): void;
  modal: ReactNode; openModal(n: ReactNode): void; closeModal(): void;
  run: LiveRun | null; send(o: { convId: string | null; projectId?: string | null; text: string; attachments?: OutAttachment[]; automationId?: string }): Promise<void>; stop(): void;
  sess: SessView | null; setSess(s: SessView | null): void;
  api<T = unknown>(path: string, init?: RequestInit): Promise<T>;
}
const Ctx = createContext<Store | null>(null);
export const useGogo = () => { const s = useContext(Ctx); if (!s) throw new Error("GogoProvider missing"); return s; };

export function GogoProvider({ userId, email, initialProfile, initialPrefs, children }: { userId: string; email: string; initialProfile: Profile; initialPrefs: Prefs; children: ReactNode }) {
  const sb = supabaseBrowser(); const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [prefs, setPrefs] = useState(initialPrefs);
  const [data, setData] = useState<Tables>(() => Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Tables);
  const [loaded, setLoaded] = useState(false);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const [modal, setModal] = useState<ReactNode>(null);
  const [run, setRun] = useState<LiveRun | null>(null);
  const [sess, setSess] = useState<SessView | null>(null);
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const toast = useCallback((msg: string) => { const id = Date.now() + Math.random(); setToasts((t) => [...t, { id, msg }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000); }, []);
  const apply = useCallback(<T extends TableName>(t: T, row: Row, del = false) => setData((d) => {
    const arr = d[t] as unknown as Row[]; const i = arr.findIndex((x) => x.id === row.id);
    const next = del ? arr.filter((x) => x.id !== row.id) : i >= 0 ? arr.map((x, j) => (j === i ? { ...x, ...row } : x)) : [row, ...arr];
    return { ...d, [t]: next };
  }), []);

  // Initial load + realtime
  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await Promise.all(TABLES.map((t) => {
        let q = sb.from(t).select("*").eq("user_id", userId).order(t === "conversations" ? "updated_at" : "created_at", { ascending: false });
        if (LIMITS[t]) q = q.limit(LIMITS[t]!);
        return q;
      }));
      if (!alive) return;
      const next = {} as Record<string, unknown>; let failed = false;
      res.forEach((r, i) => { next[TABLES[i]] = r.data || []; if (r.error) failed = true; });
      setData(next as unknown as Tables); setLoaded(true);
      if (failed) toast("Some of your data couldn't be loaded. Check your connection and refresh.");
    })();
    fetch("/api/integrations/status").then((r) => (r.ok ? r.json() : null)).then((j) => alive && setIntegrations(j)).catch(() => {});
    const ch = sb.channel(`gogo-${userId}`);
    TABLES.forEach((t) => ch.on("postgres_changes", { event: "*", schema: "public", table: t, filter: `user_id=eq.${userId}` }, (p) => {
      if (p.eventType === "DELETE") apply(t, p.old as Row, true); else apply(t, p.new as Row);
    }));
    ch.on("postgres_changes", { event: "*", schema: "public", table: "user_preferences", filter: `user_id=eq.${userId}` }, (p) => { if (p.eventType !== "DELETE") setPrefs(p.new as Prefs); });
    ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `user_id=eq.${userId}` }, (p) => {
      const m = p.new as Message;
      setMessages((all) => all[m.conversation_id] && !all[m.conversation_id].some((x) => x.id === m.id) ? { ...all, [m.conversation_id]: [...all[m.conversation_id], m] } : all);
    });
    ch.subscribe();
    return () => { alive = false; sb.removeChannel(ch); };
  }, [sb, userId, apply, toast]);

  // Theme
  useEffect(() => {
    const t = prefs.theme;
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem("gogo-theme", t); } catch { /* ignore */ }
  }, [prefs.theme]);

  // Reminder tick while the app is open (the scheduled /api/cron covers closed sessions).
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") fetch("/api/reminders/tick", { method: "POST" }).catch(() => {}); };
    const first = setTimeout(tick, 3000); const iv = setInterval(tick, 60_000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, []);

  const insert: Store["insert"] = async (t, row) => {
    const { data: r, error } = await sb.from(t).insert({ ...(row as Record<string, unknown>), user_id: userId }).select("*").single();
    if (error) { toast("Couldn't save that. " + error.message); return null; }
    apply(t, r as Row); return r;
  };
  const update: Store["update"] = async (t, id, patch) => {
    const prev = (data[t] as unknown as Row[]).find((x) => x.id === id);
    apply(t, { id, ...patch } as Row);
    const { error } = await sb.from(t).update(patch as Record<string, unknown>).eq("id", id).eq("user_id", userId);
    if (error) { if (prev) apply(t, prev); toast("Couldn't save that change. " + error.message); return false; }
    return true;
  };
  const remove: Store["remove"] = async (t, id) => {
    const prev = (data[t] as unknown as Row[]).find((x) => x.id === id);
    apply(t, { id }, true);
    const { error } = await sb.from(t).delete().eq("id", id).eq("user_id", userId);
    if (error) { if (prev) apply(t, prev); toast("Couldn't delete that. " + error.message); return false; }
    return true;
  };
  const savePrefs = async (p: Partial<Prefs>) => {
    const prev = prefs; setPrefs({ ...prefs, ...p });
    const { error } = await sb.from("user_preferences").update(p).eq("user_id", userId);
    if (error) { setPrefs(prev); toast("Couldn't save your preferences. " + error.message); }
  };
  const saveProfile = async (p: Partial<Profile>) => {
    setProfile((x) => ({ ...x, ...p }));
    const { error } = await sb.from("profiles").update(p).eq("id", userId);
    if (error) toast("Couldn't save your profile. " + error.message);
  };
  const log: Store["log"] = async (a) => { await insert("activity_logs", { category: "General", outcome: "", ...a } as Partial<Activity>); };

  // Server-created rows are fetched directly, so the UI never depends on Realtime being enabled.
  const refetch = async (t: TableName, id: string) => {
    const { data: r } = await sb.from(t).select("*").eq("id", id).eq("user_id", userId).maybeSingle();
    if (r) apply(t, r as Row);
  };
  const reload = async (t: TableName) => {
    let q = sb.from(t).select("*").eq("user_id", userId).order("created_at", { ascending: false });
    if (LIMITS[t]) q = q.limit(LIMITS[t]!);
    const { data: rows } = await q; if (rows) setData((d) => ({ ...d, [t]: rows }));
  };
  const loadMessages = useCallback(async (convId: string) => {
    const { data: ms } = await sb.from("messages").select("*").eq("conversation_id", convId).eq("user_id", userId).order("created_at", { ascending: true }).limit(400);
    setMessages((all) => ({ ...all, [convId]: (ms || []) as Message[] }));
  }, [sb, userId]);

  const api = async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const r = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
    return j as T;
  };

  const send: Store["send"] = async ({ convId, projectId = null, text, attachments = [], automationId }) => {
    if (abortRef.current) { toast("Gogo is still working on your last request."); return; }
    const ctl = new AbortController(); abortRef.current = ctl;
    let live: LiveRun = { convId, projectId, userText: text || (automationId ? "Run my routine" : ""), attachmentNames: attachments.map((a) => a.name), steps: [], text: "", refs: [], sessions: [], sources: [], error: null, reading: true };
    const set = (p: Partial<LiveRun>) => { live = { ...live, ...p }; setRun(live); };
    setRun(live);
    let resolvedConv = convId;
    try {
      const r = await fetch("/api/agent", { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: convId, projectId, text, attachments, automationId }) });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Gogo couldn't start (${r.status})`); }
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
          const e = JSON.parse(line);
          if (e.t === "conv") {
            resolvedConv = e.id; set({ convId: e.id });
            const at = new Date().toISOString();
            apply("conversations", { id: e.id, ...(convId ? { updated_at: at } : { user_id: userId, project_id: projectId, title: e.title, created_at: at, updated_at: at }) } as Row);
            if (!convId) router.replace(`/chat/${e.id}`);
          }
          else if (e.t === "step") { const s = e.step as RunStep; const steps = live.steps.some((x) => x.id === s.id) ? live.steps.map((x) => (x.id === s.id ? s : x)) : [...live.steps, s]; set({ steps, reading: steps[0]?.status === "in_progress" }); }
          else if (e.t === "text") set({ text: live.text + e.delta, reading: false });
          else if (e.t === "ref") { set({ refs: [...live.refs, e.ref] }); const tb = REF_TABLE[(e.ref as Ref).kind]; if (tb) refetch(tb, (e.ref as Ref).id); }
          else if (e.t === "session") { set({ sessions: [...live.sessions, e.session] }); setSess({ session: e.session, animate: true, min: false, plan: false, convId: resolvedConv }); }
          else if (e.t === "session_done") {
            // The browser closed after finishing; its window stays open and shows the results and Gogo's questions.
            const done = (x: BrowserSession): BrowserSession => ({ ...x, status: "completed", result: e.result, url: e.result.url || x.url });
            set({ sessions: live.sessions.some((x) => x.sid === e.sid) ? live.sessions.map((x) => (x.sid === e.sid ? done(x) : x)) : [...live.sessions, done({ sid: e.sid, kind: "live", title: e.result.title || "Browser", url: "", fields: [] })] });
            setSess((v) => (v && v.session.sid === e.sid ? { ...v, session: done(v.session), min: false, plan: false } : v));
          }
          else if (e.t === "sources") set({ sources: e.sources });
          else if (e.t === "error") set({ error: e.message });
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") set({ error: (e as Error).message || "Gogo lost the connection. Send your message again." });
    }
    abortRef.current = null;
    if (resolvedConv) await Promise.all([loadMessages(resolvedConv), ...(["activity_logs", "notifications", "memories"] as TableName[]).map(reload)]);
    // Keep an error visible if the server never saved a reply.
    setRun(live.error && !resolvedConv ? live : null);
    if (live.error && !resolvedConv) toast(live.error);
  };
  const stop = () => abortRef.current?.abort();

  const fmt = useMemo<Fmt>(() => ({ timezone: prefs.timezone, dateFormat: prefs.date_format }), [prefs.timezone, prefs.date_format]);
  const value: Store = {
    ...data, userId, email, profile, prefs, fmt, loaded, integrations, messages, loadMessages, insert, update, remove, drop: (t, id) => apply(t, { id }, true), insertLocal: (t, row) => apply(t, row), refresh: (t, id) => (id ? refetch(t, id) : reload(t)), savePrefs, saveProfile, log, toast,
    modal, openModal: setModal, closeModal: () => setModal(null), run, send, stop, sess, setSess, api,
  };
  return (
    <Ctx.Provider value={value}>
      {children}
      {modal}
      <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className="toast">{t.msg}</div>)}</div>
    </Ctx.Provider>
  );
}
