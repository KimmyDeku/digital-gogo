"use client";
// Supabase-shaped browser client for local mode: queries go to /api/local/db (scoped to the signed-in user),
// auth to /api/local/auth, uploads to /api/local/upload. "Realtime" is a light poll that emits change events.
import type { SupabaseClient } from "@supabase/supabase-js";
import { Query, type QueryResult, type QuerySpec } from "./query";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ data: null, error: { message: `Request failed (${r.status})` } })) as Promise<T>;
}
const run = (spec: QuerySpec) => post<QueryResult>("/api/local/db", spec);
type AuthRes = { data: { user: unknown; session: unknown }; error: { message: string } | null };
const auth = (action: string, body: object = {}) => post<AuthRes>("/api/local/auth", { action, ...body });
const fileUrl = (bucket: string, p: string) => `/api/local/file?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(p)}`;

type Listener = { event: string; table: string; filter?: string; cb: (p: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void };
function channel() {
  const listeners: Listener[] = []; const snaps = new Map<string, Map<string, string>>(); let timer: ReturnType<typeof setInterval> | null = null;
  const poll = async () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    const tables = [...new Set(listeners.map((l) => l.table))];
    await Promise.all(tables.map(async (t) => {
      const ls = listeners.filter((l) => l.table === t);
      const m = ls[0].filter?.match(/^(\w+)=eq\.(.+)$/);
      const q = new Query(t, run); if (m) q.eq(m[1], m[2]);
      const key = t === "user_preferences" ? "user_id" : "id";
      if (t !== "user_preferences") q.order("created_at", { ascending: false }).limit(300);
      const { data, error } = await q; if (error || !Array.isArray(data)) return;
      const prev = snaps.get(t); const next = new Map<string, string>(); const rows = data as Record<string, unknown>[];
      rows.forEach((r) => next.set(String(r[key]), JSON.stringify(r)));
      snaps.set(t, next); if (!prev) return;
      const emit = (eventType: string, n: Record<string, unknown>, o: Record<string, unknown>) => ls.forEach((l) => { if (l.event === "*" || l.event === eventType) l.cb({ eventType, new: n, old: o }); });
      rows.forEach((r) => { const id = String(r[key]); const was = prev.get(id); if (!was) emit("INSERT", r, {}); else if (was !== next.get(id)) emit("UPDATE", r, JSON.parse(was)); });
      prev.forEach((v, id) => { if (!next.has(id)) emit("DELETE", {}, JSON.parse(v)); });
    }));
  };
  const ch = {
    on(_kind: string, o: { event: string; table: string; filter?: string }, cb: Listener["cb"]) { listeners.push({ event: o.event, table: o.table, filter: o.filter, cb }); return ch; },
    subscribe() { poll(); timer = setInterval(poll, 8000); return ch; },
    unsubscribe() { if (timer) clearInterval(timer); timer = null; },
  };
  return ch;
}

export function localBrowserClient(): SupabaseClient {
  const client = {
    from: (t: string) => new Query(t, run),
    channel: () => channel(),
    removeChannel: (ch: { unsubscribe(): void }) => { ch.unsubscribe(); return Promise.resolve("ok"); },
    auth: {
      signInWithPassword: (o: { email: string; password: string }) => auth("signin", o),
      signUp: (o: { email: string; password: string; options?: { data?: { full_name?: string } } }) => auth("signup", { email: o.email, password: o.password, full_name: o.options?.data?.full_name || "" }),
      signOut: () => auth("signout"),
      updateUser: (o: { email?: string; password?: string }) => auth("update", o),
      signInWithOAuth: async () => ({ data: null, error: { message: "Google sign-in needs Supabase. In local mode, use email and password." } }),
      resetPasswordForEmail: async () => ({ data: null, error: { message: "Password reset by email needs Supabase. In local mode, sign in and change your password in Settings." } }),
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (p: string, f: Blob, o?: { contentType?: string }) => {
          const fd = new FormData(); fd.append("bucket", bucket); fd.append("path", p); fd.append("file", f); if (o?.contentType) fd.append("contentType", o.contentType);
          const r = await fetch("/api/local/upload", { method: "POST", body: fd }); const j = await r.json().catch(() => ({}));
          return r.ok ? { data: { path: p }, error: null } : { data: null, error: { message: j.error || "Upload failed" } };
        },
        getPublicUrl: (p: string) => ({ data: { publicUrl: fileUrl(bucket, p) } }),
      }),
    },
  };
  return client as unknown as SupabaseClient;
}
