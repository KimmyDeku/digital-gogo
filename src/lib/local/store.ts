import "server-only";
// File-backed data store for local mode. Everything lives in .data/ next to the app
// (or GOGO_DATA_DIR). It enforces the same per-user isolation as the Supabase RLS policies.
import fs from "node:fs";
import path from "node:path";
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { Filter, QueryResult, QuerySpec } from "./query";

type Row = Record<string, unknown>;
interface AuthUser { id: string; email: string; password: string; full_name: string; created_at: string }
interface Data { meta: { secret: string; files: Record<string, string> }; auth_users: AuthUser[]; tables: Record<string, Row[]> }

const USER_TABLES = ["user_preferences", "memories", "projects", "project_files", "conversations", "messages", "agent_runs", "agent_run_steps", "tasks", "automations", "approvals", "activity_logs", "notifications", "connected_services", "service_tokens", "oauth_states"];
const TABLES = ["profiles", ...USER_TABLES];
const PK: Record<string, string> = { profiles: "id", user_preferences: "user_id", service_tokens: "user_id,provider", oauth_states: "state", connected_services: "user_id,service" };
const NO_UPDATED_AT = new Set(["memories", "project_files", "messages", "agent_runs", "activity_logs", "notifications", "connected_services", "oauth_states"]);
const SERVER_ONLY = new Set(["service_tokens", "oauth_states"]);

const DEFAULTS: Record<string, Row> = {
  profiles: { full_name: "", avatar_url: null },
  user_preferences: { preferred_name: "", tone: "warm", language: "English", country: "Zimbabwe", city: "", timezone: "Africa/Harare", currency: "USD", date_format: "day-first", theme: "system", notify_in_app: true, notify_email: false, notify_reminders: true, notify_approvals: true, notify_scheduled: true, panels: ["today", "priority", "followups", "bills", "travel", "reminders"], panel_options: {}, onboarded: false, form_profile: {} },
  memories: { source: "confirmed" },
  projects: { purpose: "", next_step: "", status: "active", archived: false, decisions: [], milestones: [] },
  project_files: { size_bytes: 0, mime_type: "application/octet-stream", extracted_text: null },
  conversations: { project_id: null, title: "New conversation" },
  messages: { content: "", attachments: [], meta: {} },
  agent_runs: { conversation_id: null, message_id: null, title: "", status: "running", provider: null, model: null, trigger: "chat", error: null, finished_at: null },
  agent_run_steps: { detail: null, tool: null, input: null, output: null },
  tasks: { project_id: null, conversation_id: null, description: "", due_at: null, priority: "medium", category: "General", recurrence: "none", recurrence_interval: 1, recurrence_unit: "day", remind_before_minutes: null, reminded_at: null, status: "open", completed_at: null, last_done_at: null, source: "You" },
  automations: { conversation_id: null, description: "", required_inputs: [], trigger: "schedule", frequency: "weekly", day_of_week: 1, day_of_month: 1, time_of_day: "08:00", permission: "ask_first", active: false, confirmed: false, next_run_at: null, last_run_at: null, due_noted_at: null },
  approvals: { conversation_id: null, project_id: null, recipient: "", subject: "", body: "", amount: null, currency: null, details: [], consequence: "", via: null, state: "awaiting", result: null, result_detail: null, external_id: null, decided_at: null },
  activity_logs: { category: "General", outcome: "", conversation_id: null, task_id: null, project_id: null, approval_id: null },
  notifications: { body: "", link: null, read: false },
  connected_services: { account_email: null, scopes: [], status: "connected", last_error: null },
  service_tokens: { refresh_token_enc: null, expires_at: null },
  oauth_states: { return_to: "/settings" },
};

// ---------- persistence ----------
const dir = () => process.env.GOGO_DATA_DIR || path.join(process.cwd(), ".data");
const file = () => path.join(dir(), "digital-gogo.json");
const g = globalThis as unknown as { __gogoLocal?: { data: Data; timer: NodeJS.Timeout | null; readOnly: boolean } };

function load(): Data {
  if (g.__gogoLocal) return g.__gogoLocal.data;
  let data: Data | null = null;
  try { data = JSON.parse(fs.readFileSync(file(), "utf8")); } catch { /* first run */ }
  if (!data) data = { meta: { secret: randomBytes(32).toString("hex"), files: {} }, auth_users: [], tables: {} };
  for (const t of TABLES) data.tables[t] ||= [];
  data.meta.files ||= {};
  g.__gogoLocal = { data, timer: null, readOnly: false };
  save();
  return data;
}
function save() {
  const s = g.__gogoLocal; if (!s || s.readOnly) return;
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    s.timer = null;
    try {
      fs.mkdirSync(dir(), { recursive: true });
      const tmp = file() + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(s.data)); fs.renameSync(tmp, file());
    } catch (e) { s.readOnly = true; console.warn("[gogo] local mode: can't write to", dir(), "- data will only last until the server restarts.", (e as Error).message); }
  }, 150);
}
const now = () => new Date().toISOString();
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

// ---------- query engine ----------
function cmp(a: unknown, b: unknown) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = String(a), sb = String(b);
  if (/^\d{4}-\d\d-\d\dT/.test(sa) && /^\d{4}-\d\d-\d\dT/.test(sb)) return Date.parse(sa) - Date.parse(sb);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function test(row: Row, f: Filter) {
  const v = row[f.col];
  switch (f.op) {
    case "eq": return v != null && String(v) === String(f.val);
    case "neq": return v == null || String(v) !== String(f.val);
    case "in": return Array.isArray(f.val) && f.val.map(String).includes(String(v));
    case "is": return f.val === null ? v == null : v === f.val;
    case "not_is": return f.val === null ? v != null : v !== f.val;
    case "lt": return v != null && cmp(v, f.val) < 0;
    case "lte": return v != null && cmp(v, f.val) <= 0;
    case "gt": return v != null && cmp(v, f.val) > 0;
    case "gte": return v != null && cmp(v, f.val) >= 0;
  }
}
const err = (message: string, code = "LOCAL"): QueryResult => ({ data: null, error: { message, code } });
const ownerCol = (t: string) => (t === "profiles" ? "id" : "user_id");

/** Runs a query. userId = the signed-in user (scoped like RLS); null = server/admin (unscoped). */
export function execute(spec: QuerySpec, userId: string | null): QueryResult {
  const data = load(); const t = spec.table;
  if (!TABLES.includes(t)) return err(`Unknown table ${t}`, "42P01");
  const rows = data.tables[t]; const scoped = userId !== null; const oc = ownerCol(t);
  if (scoped && SERVER_ONLY.has(t)) return spec.op === "select" ? finish(spec, []) : err("permission denied", "42501");
  if (scoped && t === "connected_services" && !["select", "delete"].includes(spec.op)) return err("new row violates row-level security policy", "42501");
  const visible = (r: Row) => !scoped || r[oc] === userId;
  const matches = () => rows.filter((r) => visible(r) && spec.filters.every((f) => test(r, f)));

  // A row may only point at the caller's own project / conversation.
  const refsOk = (r: Row): string | null => {
    const uid = r.user_id as string;
    if (["conversations", "tasks", "project_files", "approvals"].includes(t) && r.project_id && !data.tables.projects.some((p) => p.id === r.project_id && p.user_id === uid)) return "project does not belong to user";
    if (t === "messages" && !data.tables.conversations.some((c) => c.id === r.conversation_id && c.user_id === uid)) return "conversation does not belong to user";
    return null;
  };

  if (spec.op === "select") return finish(spec, matches());

  if (spec.op === "delete") {
    const gone = matches(); data.tables[t] = rows.filter((r) => !gone.includes(r));
    cascade(data, t, gone); save(); return finish(spec, gone);
  }
  if (spec.op === "update") {
    const patch = clone(spec.values as Row) || {};
    if (scoped && oc in patch && patch[oc] !== userId) return err("new row violates row-level security policy", "42501");
    const hit = matches();
    for (const r of hit) {
      const next = { ...r, ...patch }; if (!NO_UPDATED_AT.has(t)) next.updated_at = now();
      const bad = refsOk(next); if (bad) return err(bad);
      Object.assign(r, next);
    }
    save(); return finish(spec, hit);
  }
  // insert / upsert
  const items = ([] as Row[]).concat(clone(spec.values as Row | Row[]) || []);
  const keys = (spec.onConflict || PK[t] || "id").split(",").map((s) => s.trim());
  const out: Row[] = [];
  for (const it of items) {
    if (scoped) { if (it[oc] != null && it[oc] !== userId) return err("new row violates row-level security policy", "42501"); it[oc] = userId; }
    const existing = spec.op === "upsert" ? rows.find((r) => keys.every((k) => it[k] != null && String(r[k]) === String(it[k]))) : undefined;
    if (existing) {
      if (!visible(existing)) return err("new row violates row-level security policy", "42501");
      const next = { ...existing, ...it }; if (!NO_UPDATED_AT.has(t)) next.updated_at = now();
      const bad = refsOk(next); if (bad) return err(bad);
      Object.assign(existing, next); out.push(existing); continue;
    }
    if (keys.length === 1 && keys[0] === "id" && it.id && rows.some((r) => r.id === it.id)) return err("duplicate key value violates unique constraint", "23505");
    const ts = now();
    const row: Row = { ...(PK[t] ? {} : { id: randomUUID() }), ...clone(DEFAULTS[t] || {}), created_at: ts, ...(NO_UPDATED_AT.has(t) ? {} : { updated_at: ts }), ...(t === "connected_services" ? { id: randomUUID(), connected_at: ts } : {}), ...it };
    const bad = refsOk(row); if (bad) return err(bad);
    rows.push(row); out.push(row);
  }
  save(); return finish(spec, out);
}
function finish(spec: QuerySpec, list: Row[]): QueryResult {
  let res = list.slice();
  if (spec.order.length) res.sort((a, b) => {
    for (const o of spec.order) {
      const va = a[o.col], vb = b[o.col];
      if (va == null || vb == null) {
        if (va == null && vb == null) continue;
        const nullsFirst = o.nullsFirst ?? !o.asc;
        return (va == null ? -1 : 1) * (nullsFirst ? 1 : -1);
      }
      const c = cmp(va, vb); if (c) return o.asc ? c : -c;
    }
    return 0;
  });
  const count = res.length;
  if (spec.limit != null) res = res.slice(0, spec.limit);
  if (spec.head) return { data: null, error: null, count };
  const outRows = clone(res);
  if (spec.single) {
    if (outRows.length > 1) return { data: null, error: { message: "More than one row returned", code: "PGRST116" } };
    if (!outRows.length) return spec.single === "maybe" ? { data: null, error: null } : { data: null, error: { message: "No rows found", code: "PGRST116" } };
    return { data: outRows[0], error: null, count: spec.count ? count : null };
  }
  return { data: outRows, error: null, count: spec.count ? count : null };
}
/** Mirrors the foreign keys' on-delete behaviour. */
function cascade(data: Data, t: string, gone: Row[]) {
  const ids = new Set(gone.map((r) => r.id));
  if (!ids.size) return;
  const nullify = (table: string, col: string) => data.tables[table].forEach((r) => { if (ids.has(r[col])) r[col] = null; });
  if (t === "projects") {
    data.tables.project_files = data.tables.project_files.filter((r) => !ids.has(r.project_id));
    ["conversations", "tasks", "approvals", "activity_logs"].forEach((x) => nullify(x, "project_id"));
  }
  if (t === "conversations") {
    data.tables.messages = data.tables.messages.filter((r) => !ids.has(r.conversation_id));
    ["agent_runs", "tasks", "automations", "approvals", "activity_logs"].forEach((x) => nullify(x, "conversation_id"));
  }
  if (t === "agent_runs") data.tables.agent_run_steps = data.tables.agent_run_steps.filter((r) => !ids.has(r.run_id));
  if (t === "tasks") nullify("activity_logs", "task_id");
  if (t === "approvals") nullify("activity_logs", "approval_id");
}

// ---------- accounts ----------
const hash = (pw: string, salt = randomBytes(16).toString("hex")) => `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
const verify = (pw: string, stored: string) => { const [salt, h] = stored.split(":"); const a = Buffer.from(h, "hex"), b = scryptSync(pw, salt, 64); return a.length === b.length && timingSafeEqual(a, b); };
export interface LocalUser { id: string; email: string; user_metadata: { full_name: string }; app_metadata: Record<string, never>; aud: string; created_at: string }
const pub = (u: AuthUser): LocalUser => ({ id: u.id, email: u.email, user_metadata: { full_name: u.full_name }, app_metadata: {}, aud: "authenticated", created_at: u.created_at });
const norm = (e: string) => e.trim().toLowerCase();

export function signUp(email: string, password: string, fullName: string): LocalUser {
  const data = load(); email = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (password.length < 8) throw new Error("Use at least 8 characters for your password.");
  if (data.auth_users.some((u) => u.email === email)) throw new Error("User already registered");
  const u: AuthUser = { id: randomUUID(), email, password: hash(password), full_name: fullName.trim(), created_at: now() };
  data.auth_users.push(u);
  // Same as the handle_new_user() trigger in the migration.
  execute({ table: "profiles", op: "insert", values: { id: u.id, full_name: u.full_name }, filters: [], order: [] }, null);
  execute({ table: "user_preferences", op: "insert", values: { user_id: u.id, preferred_name: u.full_name.split(" ")[0] || "" }, filters: [], order: [] }, null);
  save(); return pub(u);
}
export function signIn(email: string, password: string): LocalUser {
  const u = load().auth_users.find((x) => x.email === norm(email));
  if (!u || !verify(password, u.password)) throw new Error("Invalid login credentials");
  return pub(u);
}
export function localSecret() { return load().meta.secret; }
export function getAuthUser(id: string): LocalUser | null { const u = load().auth_users.find((x) => x.id === id); return u ? pub(u) : null; }
export function updateAuthUser(id: string, p: { email?: string; password?: string }) {
  const data = load(); const u = data.auth_users.find((x) => x.id === id); if (!u) throw new Error("Account not found");
  if (p.email) { const e = norm(p.email); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error("Enter a valid email address."); if (data.auth_users.some((x) => x.email === e && x.id !== id)) throw new Error("That email is already in use."); u.email = e; }
  if (p.password) { if (p.password.length < 8) throw new Error("Use at least 8 characters for your password."); u.password = hash(p.password); }
  save(); return pub(u);
}
export function deleteAuthUser(id: string) {
  const data = load();
  data.auth_users = data.auth_users.filter((u) => u.id !== id);
  for (const t of TABLES) { const oc = ownerCol(t); data.tables[t] = data.tables[t].filter((r) => r[oc] !== id); }
  const base = path.join(dir(), "files");
  for (const p of Object.keys(data.meta.files)) if (p.split("/")[1] === id) { try { fs.rmSync(path.join(base, p)); } catch { /* gone */ } delete data.meta.files[p]; }
  save();
}

// ---------- sessions (signed cookie: userId.expires.signature) ----------
const sign = (v: string) => createHmac("sha256", load().meta.secret).update(v).digest("base64url");
export function makeSession(userId: string, days = 30) { const v = `${userId}.${Date.now() + days * 864e5}`; return { value: `${v}.${sign(v)}`, maxAge: days * 86400 }; }
export function readSession(cookie: string | undefined): string | null {
  if (!cookie) return null;
  const i = cookie.lastIndexOf("."); if (i < 0) return null;
  const v = cookie.slice(0, i), sig = cookie.slice(i + 1); const exp = Number(v.split(".")[1]);
  const good = sign(v); if (sig.length !== good.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  if (!(exp > Date.now())) return null;
  const uid = v.split(".")[0];
  return getAuthUser(uid) ? uid : null;
}

// ---------- files (bucket/path under .data/files) ----------
const safePath = (bucket: string, p: string) => {
  if (!["project-files", "avatars"].includes(bucket) || p.includes("..") || p.startsWith("/")) throw new Error("Invalid path");
  return `${bucket}/${p}`;
};
export function putFile(bucket: string, p: string, buf: Buffer, contentType: string, userId: string | null) {
  if (userId && p.split("/")[0] !== userId) throw new Error("new row violates row-level security policy");
  const key = safePath(bucket, p); const full = path.join(dir(), "files", key);
  fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, buf);
  load().meta.files[key] = contentType || "application/octet-stream"; save();
}
export function getFile(bucket: string, p: string): { buf: Buffer; type: string } | null {
  const key = safePath(bucket, p); const type = load().meta.files[key]; if (!type) return null;
  try { return { buf: fs.readFileSync(path.join(dir(), "files", key)), type }; } catch { return null; }
}
export function removeFiles(bucket: string, paths: string[], userId: string | null) {
  const data = load();
  for (const p of paths) {
    if (userId && p.split("/")[0] !== userId) continue;
    const key = safePath(bucket, p); try { fs.rmSync(path.join(dir(), "files", key)); } catch { /* gone */ } delete data.meta.files[key];
  }
  save();
}
export function listFiles(bucket: string, prefix: string) {
  const start = `${bucket}/${prefix.replace(/\/$/, "")}/`;
  return Object.keys(load().meta.files).filter((k) => k.startsWith(start)).map((k) => ({ name: k.slice(start.length) }));
}
