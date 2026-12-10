import "server-only";
// The agent's tools. Every tool is a fixed server function with a validated (zod) input.
// Model output is never executed as code. Tools run with the user's own Supabase session, so RLS applies.
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BrowserSession, Prefs, Ref, RunStep, SessionResult, StepStatus } from "@/lib/types";
import { CATEGORIES } from "@/lib/types";
import { SERVICES } from "@/lib/services";
import { fmtFull, nextRun, parseLocal, trunc } from "@/lib/dates";
import { logActivity, notify } from "@/lib/server/log";
import { convert } from "@/lib/server/fx";
import { searchAvailable, webSearch } from "@/lib/server/search";
import { listEvents, readDriveFile, searchDrive, searchEmail } from "@/lib/integrations/adapters";
import { actClick, actFill, actOpen, actPress, actRead, actSearch, actType, activeSession, browserAvailable, canFinish, ensureSession, finishSession, setWaiting } from "@/lib/browser/engine";
import { FORM_FIELDS, type FormProfile } from "@/lib/types";
import type { ToolDef } from "./provider";

export type AgentEvent =
  | { t: "conv"; id: string; title: string }
  | { t: "step"; step: RunStep }
  | { t: "text"; delta: string }
  | { t: "reset_text" }
  | { t: "ref"; ref: Ref }
  | { t: "session"; session: BrowserSession }
  | { t: "session_done"; sid: string; result: SessionResult }
  | { t: "sources"; sources: { title: string; url: string }[] }
  | { t: "done"; messageId: string }
  | { t: "error"; message: string };

export interface StepHandle { step: RunStep; done(status?: StepStatus, detail?: string, label?: string): void }
export interface ToolCtx {
  db: SupabaseClient; userId: string; email: string | null; prefs: Prefs;
  conv: { id: string; project_id: string | null }; connected: Set<string>;
  step(label: string): StepHandle; emit(e: AgentEvent): void;
  refs: Ref[]; sessions: BrowserSession[]; sources: { title: string; url: string }[];
}
interface Tool<S extends z.ZodType> {
  name: string; description: string; input: S; timeoutMs?: number;
  available?(ctx: ToolCtx): boolean;
  execute(i: z.infer<S>, ctx: ToolCtx): Promise<unknown>;
}
const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool<z.ZodType>;

const fmt = (p: Prefs) => ({ timezone: p.timezone, dateFormat: p.date_format });
const cat = (c?: string) => (CATEGORIES as readonly string[]).includes(c || "") ? c! : "General";
const ref = (ctx: ToolCtx, r: Ref) => { ctx.refs.push(r); ctx.emit({ t: "ref", ref: r }); };
async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p; if (error) throw new Error(error.message); return data as T;
}
const approvalCat = (t: string) => ({ email: "Communication", message: "Communication", booking: "Travel", purchase: "Shopping", payment: "Finance", publish: "Business" }[t] || "General");

export const TOOLS = [
  tool({
    name: "create_task", description: "Create a task or reminder for the user. Returns the task id.",
    input: z.object({
      title: z.string().min(1).max(200), description: z.string().max(2000).optional(),
      due: z.string().optional().describe("Local time YYYY-MM-DDTHH:mm or YYYY-MM-DD"),
      priority: z.enum(["low", "medium", "high"]).optional(), category: z.enum(CATEGORIES).optional(),
      recurrence: z.enum(["none", "daily", "weekdays", "weekly", "monthly", "custom"]).optional().describe("Only if the user explicitly asked for repeating"),
      every: z.number().int().min(1).max(365).optional().describe("For custom recurrence: every N units"),
      unit: z.enum(["day", "week", "month"]).optional(),
      remind_minutes_before: z.number().int().min(0).max(43200).optional().describe("Reminder offset; 0 = at due time"),
      project_id: z.string().uuid().optional(),
    }),
    async execute(i, ctx) {
      const s = ctx.step(`Adding “${trunc(i.title, 50)}” to your tasks`);
      const due = parseLocal(i.due, ctx.prefs.timezone);
      const rec = due ? i.recurrence || "none" : "none";
      const row = await must(ctx.db.from("tasks").insert({
        user_id: ctx.userId, title: i.title, description: i.description || "", due_at: due, priority: i.priority || "medium", category: cat(i.category),
        recurrence: rec, recurrence_interval: i.every || 1, recurrence_unit: i.unit || "day",
        remind_before_minutes: due && i.remind_minutes_before != null ? i.remind_minutes_before : due ? 0 : null,
        project_id: await ownProject(ctx, i.project_id) || ctx.conv.project_id, conversation_id: ctx.conv.id, source: "Gogo",
      }).select("id").single()) as { id: string };
      ref(ctx, { kind: "task", id: row.id, label: i.title });
      await logActivity(ctx.db, ctx.userId, { kind: "task", title: `Task added: ${i.title}`, status: "completed", category: cat(i.category), task_id: row.id, conversation_id: ctx.conv.id, outcome: due ? "Due " + fmtFull(due, fmt(ctx.prefs)) : "No due date" });
      s.done("completed", due ? "Due " + fmtFull(due, fmt(ctx.prefs)) : undefined);
      return { id: row.id, due: due ? fmtFull(due, fmt(ctx.prefs)) : null, recurrence: rec };
    },
  }),
  tool({
    name: "update_task", description: "Change or complete an existing task by id (see OPEN TASKS).",
    input: z.object({ id: z.string().uuid(), title: z.string().max(200).optional(), description: z.string().max(2000).optional(), due: z.string().optional(), priority: z.enum(["low", "medium", "high"]).optional(), status: z.enum(["open", "done"]).optional() }),
    async execute(i, ctx) {
      const t = await must(ctx.db.from("tasks").select("*").eq("id", i.id).eq("user_id", ctx.userId).maybeSingle()) as { id: string; title: string } | null;
      if (!t) throw new Error("No task with that id");
      const s = ctx.step(i.status === "done" ? `Marking “${trunc(t.title, 40)}” as done` : `Updating “${trunc(t.title, 40)}”`);
      const patch: Record<string, unknown> = {};
      if (i.title) patch.title = i.title; if (i.description != null) patch.description = i.description;
      if (i.due) { patch.due_at = parseLocal(i.due, ctx.prefs.timezone); patch.reminded_at = null; }
      if (i.priority) patch.priority = i.priority;
      if (i.status === "done") { patch.status = "done"; patch.completed_at = new Date().toISOString(); }
      if (i.status === "open") { patch.status = "open"; patch.completed_at = null; }
      await must(ctx.db.from("tasks").update(patch).eq("id", i.id).eq("user_id", ctx.userId));
      ref(ctx, { kind: "task", id: t.id, label: (i.title || t.title) });
      if (i.status === "done") await logActivity(ctx.db, ctx.userId, { kind: "task", title: `Done: ${t.title}`, status: "completed", task_id: t.id, conversation_id: ctx.conv.id, outcome: "Marked as done by Gogo" });
      s.done(); return { ok: true };
    },
  }),
  tool({
    name: "create_project", description: "Create a project workspace for longer-running work. Returns its id.",
    input: z.object({ name: z.string().min(1).max(120), purpose: z.string().max(1000).optional(), next_step: z.string().max(300).optional() }),
    async execute(i, ctx) {
      const s = ctx.step(`Setting up the “${trunc(i.name, 40)}” project`);
      const p = await must(ctx.db.from("projects").insert({ user_id: ctx.userId, name: i.name, purpose: i.purpose || "", next_step: i.next_step || "" }).select("id").single()) as { id: string };
      ref(ctx, { kind: "project", id: p.id, label: i.name });
      await logActivity(ctx.db, ctx.userId, { kind: "project", title: `Project created: ${i.name}`, status: "completed", category: "Projects", project_id: p.id, conversation_id: ctx.conv.id, outcome: "Workspace ready" });
      s.done(); return { id: p.id };
    },
  }),
  tool({
    name: "update_project", description: "Record a decision, add a milestone, or set status/next step on a project.",
    input: z.object({ id: z.string().uuid(), add_decision: z.string().max(500).optional(), add_milestone: z.string().max(300).optional(), milestone_due: z.string().optional(), status: z.enum(["active", "on hold", "done"]).optional(), next_step: z.string().max(300).optional() }),
    async execute(i, ctx) {
      const p = await must(ctx.db.from("projects").select("*").eq("id", i.id).eq("user_id", ctx.userId).maybeSingle()) as { id: string; name: string; decisions: unknown[]; milestones: unknown[] } | null;
      if (!p) throw new Error("No project with that id");
      const s = ctx.step(`Updating the ${trunc(p.name, 40)} project`);
      const patch: Record<string, unknown> = {};
      if (i.add_decision) patch.decisions = [...(p.decisions || []), { id: crypto.randomUUID(), text: i.add_decision, at: new Date().toISOString() }];
      if (i.add_milestone) patch.milestones = [...(p.milestones || []), { id: crypto.randomUUID(), text: i.add_milestone, due: parseLocal(i.milestone_due, ctx.prefs.timezone), done: false }];
      if (i.status) patch.status = i.status; if (i.next_step) patch.next_step = i.next_step;
      await must(ctx.db.from("projects").update(patch).eq("id", i.id).eq("user_id", ctx.userId));
      ref(ctx, { kind: "project", id: p.id, label: p.name }); s.done(); return { ok: true };
    },
  }),
  tool({
    name: "read_project_file", description: "Read the full extracted text of a file in the current project (see CURRENT PROJECT files).",
    input: z.object({ file_id: z.string().uuid() }),
    available: (ctx) => !!ctx.conv.project_id,
    async execute(i, ctx) {
      const f = await must(ctx.db.from("project_files").select("name,extracted_text,project_id").eq("id", i.file_id).eq("user_id", ctx.userId).maybeSingle()) as { name: string; extracted_text: string | null; project_id: string } | null;
      if (!f || f.project_id !== ctx.conv.project_id) throw new Error("No such file in this project");
      const s = ctx.step(`Reading ${trunc(f.name, 50)}`);
      s.done(f.extracted_text ? "completed" : "blocked", f.extracted_text ? undefined : "This file type can't be read");
      return { name: f.name, text: f.extracted_text ? f.extracted_text.slice(0, 50_000) : null };
    },
  }),
  tool({
    name: "request_approval", description: "Prepare a consequential action (email, message, booking, purchase, payment, form, publishing, cancellation) for the user to approve, edit or reject. Nothing is sent or paid by this tool. Emails and messages open a compose window that types the draft live.",
    input: z.object({
      type: z.enum(["email", "message", "booking", "purchase", "payment", "form", "publish", "cancel", "other"]),
      title: z.string().min(1).max(160).describe("Short, e.g. 'Send reply to Tendai Moyo'"),
      recipient: z.string().max(300).optional(), subject: z.string().max(300).optional(), body: z.string().max(10000).optional(),
      amount: z.number().optional(), currency: z.string().max(5).optional(),
      details: z.array(z.object({ label: z.string().max(60), value: z.string().max(300) })).max(12).optional(),
      consequence: z.string().max(500).optional().describe("What can't be undone, costs, deadlines"),
      via: z.enum(["gmail", "outlook", "whatsapp", "sms", "other"]).optional().describe("Service to send an email/message through"),
    }),
    async execute(i, ctx) {
      if ((i.type === "email" || i.type === "message") && i.body) {
        const svc = i.via && SERVICES[i.via] ? i.via : i.type === "email" ? (ctx.connected.has("outlook") && !ctx.connected.has("gmail") ? "outlook" : "gmail") : "whatsapp";
        const session: BrowserSession = { sid: sid(), kind: "email", type: i.type, via: svc, title: i.title, url: "", fields: [{ label: "To", value: trunc(i.recipient || "(add a recipient)", 120) }, { label: "Subject", value: trunc(i.subject || "", 200) }, { label: "Message", value: i.body.slice(0, 4000) }] };
        const s = ctx.step(`Writing the draft in session ${session.sid}`);
        ctx.sessions.push(session); ctx.emit({ t: "session", session });
        s.done("completed", ctx.connected.has(svc) ? `Draft written; ${SERVICES[svc].name} will send it only after you approve` : "Draft written; not sent");
      }
      const s = ctx.step("Preparing this for your approval");
      const via = i.via || (i.type === "email" ? (ctx.connected.has("gmail") ? "gmail" : ctx.connected.has("outlook") ? "outlook" : "gmail") : null);
      const a = await must(ctx.db.from("approvals").insert({
        user_id: ctx.userId, conversation_id: ctx.conv.id, project_id: ctx.conv.project_id, type: i.type, title: i.title,
        recipient: i.recipient || "", subject: i.subject || "", body: i.body || "", amount: i.amount ?? null, currency: i.currency || ctx.prefs.currency,
        details: i.details || [], consequence: i.consequence || "", via,
      }).select("id").single()) as { id: string };
      ref(ctx, { kind: "approval", id: a.id, label: i.title });
      await logActivity(ctx.db, ctx.userId, { kind: "approval", title: i.title, status: "awaiting_approval", category: approvalCat(i.type), conversation_id: ctx.conv.id, approval_id: a.id, outcome: "Drafted — waiting for you" });
      await notify(ctx.db, ctx.userId, "approvals", { title: "Waiting for your approval: " + trunc(i.title, 60), link: `/chat/${ctx.conv.id}` }, ctx.email);
      s.done("waiting", "Nothing has been sent or paid", "Waiting for your approval");
      const canSend = via && ctx.connected.has(via) && (i.type === "email");
      return { id: a.id, state: "awaiting_approval", will_send_on_approval: !!canSend, note: canSend ? `Not sent yet. If the user approves, it will be sent through ${SERVICES[via!].name}.` : "Not sent. No connected service can carry this out, so approving only records the decision." };
    },
  }),
  tool({
    name: "propose_automation", description: "Propose a reusable routine Gogo runs on a schedule (e.g. weekly planning). It stays OFF until the user confirms it.",
    input: z.object({
      name: z.string().min(1).max(100), description: z.string().max(300).optional(), instructions: z.string().min(1).max(2000).describe("What Gogo should do each run"),
      required_inputs: z.array(z.string().max(100)).max(8).optional(),
      frequency: z.enum(["daily", "weekly", "monthly"]), day_of_week: z.number().int().min(0).max(6).optional().describe("0=Sunday"),
      day_of_month: z.number().int().min(1).max(28).optional(), time: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
      permission: z.enum(["draft_only", "ask_first"]).optional(),
    }),
    async execute(i, ctx) {
      const s = ctx.step(`Drafting the “${trunc(i.name, 40)}” routine`);
      const a = { frequency: i.frequency, day_of_week: i.day_of_week ?? 1, day_of_month: i.day_of_month ?? 1, time_of_day: (i.time || "08:00").padStart(5, "0") };
      const row = await must(ctx.db.from("automations").insert({
        user_id: ctx.userId, conversation_id: ctx.conv.id, name: i.name, description: i.description || "", instructions: i.instructions,
        required_inputs: i.required_inputs || [], ...a, permission: i.permission || "ask_first", active: false, confirmed: false, next_run_at: nextRun(a, ctx.prefs.timezone),
      }).select("id").single()) as { id: string };
      ref(ctx, { kind: "automation", id: row.id, label: i.name });
      await logActivity(ctx.db, ctx.userId, { kind: "automation", title: `Routine proposed: ${i.name}`, status: "suggested", conversation_id: ctx.conv.id, outcome: "Off until you turn it on" });
      s.done("waiting", "Off until you turn it on", `Waiting for you to turn on “${trunc(i.name, 40)}”`);
      return { id: row.id, active: false };
    },
  }),
  tool({
    name: "remember", description: "Save a lasting preference or fact the user stated, so you can use it later. The user can review and delete it.",
    input: z.object({ fact: z.string().min(1).max(400) }),
    async execute(i, ctx) {
      const s = ctx.step("Noting this for next time");
      const m = await must(ctx.db.from("memories").insert({ user_id: ctx.userId, text: i.fact, source: "inferred" }).select("id").single()) as { id: string };
      s.done("completed", trunc(i.fact, 80)); return { id: m.id };
    },
  }),
  tool({
    name: "open_browser_session",
    description: "Open a visible browser session window that PREVIEWS a website task (flights, hotels, shopping, a search or a form) with the user's details filled in. No website is visited and no results are retrieved. Returns a real https link for live results.",
    input: z.object({
      kind: z.enum(["flights", "hotels", "shopping", "search", "form"]), title: z.string().min(1).max(120),
      url: z.string().max(2000).optional().describe("Real https link: Google Flights https://www.google.com/travel/flights?q=<encoded>, hotels https://www.google.com/travel/hotels?q=<encoded>, else https://www.google.com/search?q=<encoded>"),
      fields: z.array(z.object({ label: z.string().max(30), value: z.string().max(120) })).min(1).max(6),
    }),
    available: () => !browserAvailable(),
    async execute(i, ctx) {
      let url = "";
      try { const u = new URL(i.url || ""); if (u.protocol === "https:") url = u.toString(); } catch { /* fall back */ }
      if (!url) url = "https://www.google.com/search?q=" + encodeURIComponent([i.title, ...i.fields.map((f) => f.value)].join(" "));
      const session: BrowserSession = { sid: sid(), kind: i.kind, title: i.title, url, fields: i.fields };
      const s = ctx.step(`Opening browser session ${session.sid}`);
      ctx.sessions.push(session); ctx.emit({ t: "session", session });
      await logActivity(ctx.db, ctx.userId, { kind: "session", title: `Browser session ${session.sid}: ${i.title}`, status: "drafted", category: ["flights", "hotels"].includes(i.kind) ? "Travel" : "General", conversation_id: ctx.conv.id, outcome: "Search prepared as a preview. No website visited, nothing booked." });
      s.done("completed", "Preview only: no website was visited");
      return { session_id: session.sid, status: "preview_only", link: url, note: "Only a preview was shown. No website was visited and no prices were retrieved. Point the user to the live link; never quote prices as found." };
    },
  }),
  tool({
    name: "request_connection", description: "Ask the user to connect an account Gogo needs (email, calendar, messaging, mobile money, utilities). Shows a Connect card. Call it, then stop and wait for the user's choice.",
    input: z.object({ service: z.enum(["gmail", "google_calendar", "google_drive", "outlook", "whatsapp", "mobile_money", "electricity"]).describe("gmail, google_calendar and google_drive all connect through one Google account sign-in"), reason: z.string().max(200) }),
    async execute(i, ctx) {
      if (ctx.connected.has(i.service)) return { connected: true, note: "Already connected; go ahead and use it." };
      const s = ctx.step(`Asking you to connect ${SERVICES[i.service].name}`);
      ref(ctx, { kind: "connect", id: i.service, label: i.reason });
      await logActivity(ctx.db, ctx.userId, { kind: "connection", title: `Connection requested: ${SERVICES[i.service].name}`, status: "awaiting_approval", category: "Connections", conversation_id: ctx.conv.id, outcome: i.reason });
      s.done("waiting", "Waiting for you to connect or continue without");
      return { shown: true, connected: false, note: "Card shown. Stop and wait for the user's choice." };
    },
  }),
  tool({
    name: "web_search", description: "Search the live web. Returns real titles, URLs and snippets. Cite the URLs you rely on.",
    input: z.object({ query: z.string().min(2).max(300), max_results: z.number().int().min(1).max(8).optional() }),
    available: () => searchAvailable(),
    async execute(i, ctx) {
      const s = ctx.step(`Searching the web: ${trunc(i.query, 60)}`);
      const results = await webSearch(i.query, i.max_results || 5);
      results.forEach((r) => { if (!ctx.sources.some((x) => x.url === r.url)) ctx.sources.push({ title: r.title, url: r.url }); });
      ctx.emit({ t: "sources", sources: ctx.sources });
      s.done("completed", `${results.length} result${results.length === 1 ? "" : "s"}`);
      return results;
    },
  }),
  tool({
    name: "convert_currency", description: "Convert an amount between currencies using a live exchange-rate source. Always tell the user the rate and its timestamp.",
    input: z.object({ amount: z.number(), from: z.string().min(3).max(4), to: z.string().min(3).max(4) }),
    async execute(i, ctx) {
      const s = ctx.step(`Checking the ${i.from.toUpperCase()}→${i.to.toUpperCase()} rate`);
      try { const r = await convert(i.amount, i.from, i.to); s.done("completed", `Rate updated ${r.rate_updated}`); return r; }
      catch (e) { s.done("failed", (e as Error).message); throw e; }
    },
  }),
  tool({
    name: "search_email", description: "Search the user's connected mailbox (Gmail query syntax for Gmail, e.g. 'is:unread newer_than:7d').",
    input: z.object({ query: z.string().max(300), max_results: z.number().int().min(1).max(15).optional() }),
    available: (ctx) => ctx.connected.has("gmail") || ctx.connected.has("outlook"),
    async execute(i, ctx) {
      const via = ctx.connected.has("gmail") ? "gmail" : "outlook";
      const s = ctx.step(`Searching your ${SERVICES[via].name}`);
      const r = await searchEmail(ctx.userId, via, i.query, i.max_results || 8);
      s.done("completed", `${r.length} message${r.length === 1 ? "" : "s"}`); return r;
    },
  }),
  tool({
    name: "search_drive", description: "Search the user's Google Drive by file name or contents. Empty query lists recent files.",
    input: z.object({ query: z.string().max(200) }),
    available: (ctx) => ctx.connected.has("google_drive"),
    async execute(i, ctx) {
      const s = ctx.step(i.query ? `Searching your Google Drive for “${trunc(i.query, 40)}”` : "Looking at your recent Google Drive files");
      const r = await searchDrive(ctx.userId, i.query); s.done("completed", `${r.length} file${r.length === 1 ? "" : "s"}`); return r;
    },
  }),
  tool({
    name: "read_drive_file", description: "Read a Google Drive file (Docs, Sheets as CSV, Slides, PDFs, text) by its id from search_drive.",
    input: z.object({ id: z.string().min(5).max(200) }),
    available: (ctx) => ctx.connected.has("google_drive"),
    async execute(i, ctx) {
      const s = ctx.step("Reading a file from your Google Drive");
      const r = await readDriveFile(ctx.userId, i.id); s.done(r.text ? "completed" : "blocked", trunc(r.name, 60));
      if (r.link && !ctx.sources.some((x) => x.url === r.link)) { ctx.sources.push({ title: r.name, url: r.link }); ctx.emit({ t: "sources", sources: ctx.sources }); }
      return r;
    },
  }),
  tool({
    name: "list_calendar_events", description: "List events from the user's connected calendar between two local times (YYYY-MM-DDTHH:mm).",
    input: z.object({ from: z.string(), to: z.string() }),
    available: (ctx) => ctx.connected.has("google_calendar") || ctx.connected.has("outlook"),
    async execute(i, ctx) {
      const via = ctx.connected.has("google_calendar") ? "google_calendar" : "outlook";
      const from = parseLocal(i.from, ctx.prefs.timezone), to = parseLocal(i.to, ctx.prefs.timezone);
      if (!from || !to) throw new Error("from and to must be dates");
      const s = ctx.step(`Checking your ${SERVICES[via].name}`);
      const r = await listEvents(ctx.userId, via, from, to);
      s.done("completed", `${r.length} event${r.length === 1 ? "" : "s"}`);
      return r.map((e) => ({ ...e, start_local: fmtFull(e.start, fmt(ctx.prefs)), end_local: fmtFull(e.end, fmt(ctx.prefs)) }));
    },
  }),

  // ---------- real browsing (Playwright) ----------
  tool({
    name: "browser_search", timeoutMs: 75_000,
    description: "Search the live web in Gogo's own browser (the user watches it in the session window). Returns result titles, links and snippets.",
    input: z.object({ query: z.string().min(2).max(200) }),
    available: () => browserAvailable(),
    async execute(i, ctx) { return browse(ctx, `Searching the web: ${trunc(i.query, 50)}`, (e) => actSearch(e, i.query), (r) => { (r as { results: { title: string; url: string }[] }).results.forEach((x) => { if (!ctx.sources.some((s) => s.url === x.url)) ctx.sources.push({ title: x.title, url: x.url }); }); ctx.emit({ t: "sources", sources: ctx.sources }); }); },
  }),
  tool({
    name: "browser_open", timeoutMs: 75_000,
    description: "Open a web page in Gogo's browser and read it. Returns the page text and its clickable controls and fields. For flights use https://www.google.com/travel/flights?q=<URL-encoded natural-language search>; for hotels https://www.google.com/travel/hotels?q=<encoded>.",
    input: z.object({ url: z.string().min(4).max(2000) }),
    available: () => browserAvailable(),
    async execute(i, ctx) { return browse(ctx, `Opening ${trunc(i.url.replace(/^https?:\/\//, "").split(/[/?#]/)[0], 40)}`, (e) => actOpen(e, i.url), (r) => { const p = r as { url: string; title: string }; if (p.url && !ctx.sources.some((s) => s.url === p.url)) { ctx.sources.push({ title: p.title || p.url, url: p.url }); ctx.emit({ t: "sources", sources: ctx.sources }); } }); },
  }),
  tool({
    name: "browser_type", timeoutMs: 75_000,
    description: "Type into a field on the current page (found by its label, placeholder or name, as listed by browser_open/browser_read). submit=true presses Enter afterwards. Never use for passwords or payment details.",
    input: z.object({ field: z.string().max(80), text: z.string().min(1).max(300), submit: z.boolean().optional() }),
    available: () => browserAvailable(),
    async execute(i, ctx) { return browse(ctx, `Typing “${trunc(i.text, 30)}” into ${trunc(i.field, 30) || "the page"}`, (e) => actType(e, i.field, i.text, !!i.submit)); },
  }),
  tool({
    name: "browser_fill", timeoutMs: 90_000,
    description: "Fill several fields of a form in ONE step (faster than browser_type for each), e.g. [{field:'Where from?',text:'Harare'},{field:'Where to?',text:'Tokyo'},{field:'Departure',text:'Dec 16'}]. Autocomplete suggestions are picked automatically. submit=true presses Enter at the end.",
    input: z.object({ fields: z.array(z.object({ field: z.string().min(1).max(80), text: z.string().min(1).max(300) })).min(1).max(10), submit: z.boolean().optional() }),
    available: () => browserAvailable(),
    async execute(i, ctx) { return browse(ctx, `Filling in ${trunc(i.fields.map((f) => f.field).join(", "), 50)}`, (e) => actFill(e, i.fields, !!i.submit)); },
  }),
  tool({
    name: "browser_press", timeoutMs: 45_000,
    description: "Press a key on the current page (Enter, Tab, Escape, ArrowDown, ArrowUp, Backspace, PageDown, Space) or 'Back' to go to the previous page.",
    input: z.object({ key: z.enum(["Enter", "Tab", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Space", "Back"]) }),
    available: () => browserAvailable(),
    async execute(i, ctx) { return browse(ctx, i.key === "Back" ? "Going back" : `Pressing ${i.key}`, (e) => actPress(e, i.key)); },
  }),
  tool({
    name: "get_my_details",
    description: "Get the user's saved personal details for filling in website forms (name, email, phone, address…). Never includes passwords. If something you need is missing, ask the user for it.",
    input: z.object({}),
    async execute(_i, ctx) {
      const s = ctx.step("Looking up your details for the form");
      const { data } = await ctx.db.from("user_preferences").select("form_profile").eq("user_id", ctx.userId).maybeSingle();
      const p = ((data?.form_profile || {}) as FormProfile);
      const have = Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === "string" && v.trim()));
      const missing = FORM_FIELDS.filter(([k]) => !have[k]).map(([, l]) => l);
      s.done("completed", Object.keys(have).length ? `Found: ${Object.keys(have).map((k) => FORM_FIELDS.find(([f]) => f === k)?.[1] || k).join(", ")}` : "None saved yet");
      return { details: have, missing, note: Object.keys(have).length ? "Use only the details the form needs. Tell the user which details you filled in." : "No details saved. Ask the user for what this form needs (they can also save them in Settings → Personalisation)." };
    },
  }),
  tool({
    name: "save_my_details",
    description: "Save personal details the user has just told you (e.g. their email or phone) so you can fill forms for them next time. Only save what the user gave you. Never passwords or card numbers.",
    input: z.object({ first_name: z.string().max(80).optional(), last_name: z.string().max(80).optional(), email: z.string().max(200).optional(), phone: z.string().max(40).optional(), username: z.string().max(80).optional(), date_of_birth: z.string().max(40).optional(), address: z.string().max(200).optional(), city: z.string().max(80).optional(), postcode: z.string().max(20).optional(), country: z.string().max(80).optional() }),
    async execute(i, ctx) {
      const add = Object.fromEntries(Object.entries(i).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, (v as string).trim()]));
      if (!Object.keys(add).length) throw new Error("Nothing to save");
      const s = ctx.step("Saving your details for next time");
      const { data } = await ctx.db.from("user_preferences").select("form_profile").eq("user_id", ctx.userId).maybeSingle();
      const { error } = await ctx.db.from("user_preferences").update({ form_profile: { ...((data?.form_profile || {}) as object), ...add } }).eq("user_id", ctx.userId);
      if (error) { s.done("failed", error.message); throw new Error(error.message); }
      s.done("completed", Object.keys(add).map((k) => FORM_FIELDS.find(([f]) => f === k)?.[1] || k).join(", "));
      return { saved: Object.keys(add) };
    },
  }),
  tool({
    name: "browser_finish",
    description: "End the browser session once the search or task is done and you have read the results. The browser closes and its window shows your summary, the best options and your follow-up questions. When the user answers, any browser tool opens a NEW session that carries on from the same page with the same sign-ins. Don't call it while the user has a step to do in the window, a form is half-filled, or you've asked them to pay there.",
    input: z.object({
      summary: z.string().min(3).max(600).describe("One or two sentences: what you searched and what you found"),
      highlights: z.array(z.object({ title: z.string().max(120), detail: z.string().max(200).optional(), url: z.string().max(600).optional() })).max(6).optional().describe("The best options you actually read, e.g. {title:'Emirates · USD 1,342', detail:'15:55 → 17:30+1 · 1 stop · 20h 35m', url}"),
      questions: z.array(z.string().min(3).max(160)).min(1).max(3).describe("Short follow-up questions that move the task forward, e.g. 'Shall I check return flights on 23 Dec?'"),
    }),
    available: () => browserAvailable(),
    async execute(i, ctx) {
      const e = activeSession(ctx.userId, ctx.conv.id);
      if (!e) return { finished: false, note: "There is no open browser session to finish." };
      if (!canFinish(e)) return { finished: false, note: e.waiting ? "The user still has a step to do in the window, so the session stays open." : "A form has unsaved typing, so the session stays open. Submit it or ask the user first." };
      const r = await completeSession(ctx, e, { summary: i.summary, highlights: (i.highlights || []).map((h) => ({ ...h, url: h.url && /^https?:\/\//.test(h.url) ? h.url : undefined })), questions: i.questions });
      return { finished: true, session_id: e.sid, last_page: r.url, note: "The window now shows the results and your questions. Reply briefly with the results and ask the same follow-up question(s). When the user answers, just use the browser tools: a new session opens and carries on from this page." };
    },
  }),
  tool({
    name: "browser_hand_over",
    description: "Hand the browser to the user for a step only they should do: typing a password or verification code, solving an 'I'm not a robot' check, paying, or choosing something personal. The session window shows 'Your turn' with your message. Call it, tell the user in one line what to do, then STOP and wait for them to say they're done.",
    input: z.object({ reason: z.enum(["password", "verification_code", "captcha", "payment", "choice", "other"]), message: z.string().min(3).max(160).describe("Short instruction shown to the user, e.g. 'Type your Booking.com password, then tap I’m done'") }),
    available: () => browserAvailable(),
    async execute(i, ctx) {
      const s = ctx.step(`Your turn: ${trunc(i.message, 70)}`);
      const { entry } = await ensureSession(ctx.userId, ctx.conv.id, { timezone: ctx.prefs.timezone });
      if (!ctx.sessions.some((x) => x.sid === entry.sid)) { const session = { sid: entry.sid, kind: "live" as const, title: entry.title || "Browser", url: entry.url, fields: [] }; ctx.sessions.push(session); ctx.emit({ t: "session", session }); }
      setWaiting(entry.sid, ctx.userId, i.message);
      ref(ctx, { kind: "handover", id: entry.sid, label: i.message });
      s.done("waiting", "Waiting for you in the session window");
      return { handed_over: true, note: "Stop now. The user will act in the session window and then tell you they're done; then continue (e.g. browser_read to check, or press the next button)." };
    },
  }),
  tool({
    name: "browser_click", timeoutMs: 75_000,
    description: "Click a button, link, tab or option on the current page by its visible text. Never clicks payment or final booking buttons.",
    input: z.object({ target: z.string().min(1).max(120) }),
    available: () => browserAvailable(),
    async execute(i, ctx) { return browse(ctx, `Clicking “${trunc(i.target, 40)}”`, (e) => actClick(e, i.target)); },
  }),
  tool({
    name: "browser_read", timeoutMs: 60_000,
    description: "Read the current page again. focus = words to look for (e.g. 'price USD depart') to get just those parts; scroll = 'down' | 'up' | 'top' to move first.",
    input: z.object({ focus: z.string().max(100).optional(), scroll: z.enum(["down", "up", "top"]).optional() }),
    available: () => browserAvailable(),
    async execute(i, ctx) { return browse(ctx, i.scroll ? `Scrolling ${i.scroll}` : "Reading the page", (e) => actRead(e, i.focus, i.scroll)); },
  }),
];

type Entry = Awaited<ReturnType<typeof ensureSession>>["entry"];
/** Finishes a live session: closes the browser, marks the plan done and shows the results in its window. */
export async function completeSession(ctx: ToolCtx, e: Entry, r: Pick<SessionResult, "summary" | "highlights" | "questions">) {
  const s = ctx.step(`Finishing session ${e.sid}`);
  const result = await finishSession(e, { summary: trunc(r.summary, 600), highlights: r.highlights.slice(0, 6), questions: r.questions.slice(0, 3) });
  let session = ctx.sessions.find((x) => x.sid === e.sid);
  // A session opened in an earlier reply (e.g. before a hand-over) is added to this reply too.
  if (!session) { session = { sid: e.sid, kind: "live", title: result.title || "Browser", url: "", fields: [], ...(e.resumedFrom ? { resumedFrom: e.resumedFrom } : {}) }; ctx.sessions.push(session); }
  session.status = "completed"; session.result = result; if (result.url && result.url !== "about:blank") session.url = result.url;
  ctx.emit({ t: "session_done", sid: e.sid, result });
  await logActivity(ctx.db, ctx.userId, { kind: "session", title: `Browser session ${e.sid} completed`, status: "completed", category: "General", conversation_id: ctx.conv.id, outcome: trunc(r.summary, 300) });
  s.done("completed", "Results shown in the session window", `Session ${e.sid} completed`);
  return result;
}
/** Runs a browser action in this conversation's session, opening the live window the first time. */
async function browse(ctx: ToolCtx, label: string, fn: (e: Entry) => Promise<unknown>, after?: (r: unknown) => void) {
  const s = ctx.step(label);
  let entry: Entry; let created = false;
  try { ({ entry, created } = await ensureSession(ctx.userId, ctx.conv.id, { timezone: ctx.prefs.timezone })); }
  catch (e) { s.done("failed", (e as Error).message); throw e; }
  let session = ctx.sessions.find((x) => x.sid === entry.sid);
  if (!session) {
    session = { sid: entry.sid, kind: "live", status: "live", title: label, url: entry.url === "about:blank" ? (entry.resumeUrl || "") : entry.url, fields: [], ...(entry.resumedFrom ? { resumedFrom: entry.resumedFrom } : {}) };
    ctx.sessions.push(session); ctx.emit({ t: "session", session: { ...session } });
  }
  const resumed = created && entry.resumedFrom ? { resumed_from: entry.resumedFrom, note: `New session ${entry.sid} carries on from ${entry.resumedFrom}: same sign-ins and cookies${entry.resumeUrl ? `; acting on the page reopens ${entry.resumeUrl}` : ""}.` } : null;
  try {
    const r0 = await fn(entry);
    const r = resumed && r0 && typeof r0 === "object" ? { ...resumed, ...(r0 as object) } : r0;
    const page = r as { url?: string; title?: string };
    if (page.url) { session.url = page.url; session.title = page.title || session.title; }
    after?.(r); s.done("completed", page.title ? trunc(page.title, 70) : undefined);
    return r;
  } catch (e) {
    const msg = (e as Error).message.split("\n")[0];
    s.done(/doesn.t press|won.t type|only browses/i.test(msg) ? "blocked" : "failed", trunc(msg, 120));
    throw new Error(msg);
  }
}

/** If Gogo finished its reply without ending a browser session it no longer needs, ends it here, using the reply
 *  for the summary, the options card for highlights and the reply's questions as the follow-ups. The session
 *  stays open when the user has a step to do in it, a form is half-filled, or an approval (e.g. paying) is pending. */
export async function autoFinish(ctx: ToolCtx, reply: string) {
  if (!browserAvailable() || !reply.trim()) return;
  const e = activeSession(ctx.userId, ctx.conv.id);
  if (!e || !canFinish(e) || !ctx.sessions.some((x) => x.sid === e.sid && x.kind === "live" && x.status !== "completed")) return;
  if (ctx.refs.some((r) => r.kind === "approval" || r.kind === "handover")) return;
  if (!e.log.some((l) => l.status === "completed" && !l.label.startsWith("Resuming"))) return;
  const highlights: SessionResult["highlights"] = [];
  for (const m of reply.matchAll(/```gogo\s*([\s\S]*?)```/g)) {
    try {
      const c = JSON.parse(m[1]) as { type?: string; rows?: unknown[][]; points?: string[] };
      if (c.type === "comparison" && Array.isArray(c.rows)) c.rows.slice(0, 5).forEach((r) => { const cells = r.map((x) => String(x ?? "")).filter(Boolean); if (cells.length) highlights.push({ title: trunc(cells[0], 120), detail: cells.slice(1).join(" · ").slice(0, 200) || undefined }); });
      else if (c.type === "summary" && Array.isArray(c.points)) c.points.slice(0, 5).forEach((p) => highlights.push({ title: trunc(String(p), 120) }));
    } catch { /* not a card */ }
  }
  const prose = reply.replace(/```[\s\S]*?```/g, " ").replace(/[*_#>`]/g, "").replace(/\s+/g, " ").trim();
  const sentences = prose.split(/(?<=[.!?])\s+/);
  const questions = sentences.filter((x) => x.endsWith("?") && x.length > 8).slice(-3).map((q) => trunc(q, 160));
  const summary = trunc(sentences.filter((x) => !x.endsWith("?")).join(" ") || prose, 400);
  await completeSession(ctx, e, { summary, highlights, questions: questions.length ? questions : ["Shall I look into one of these in more detail, or carry on with the next step?"] });
}

async function ownProject(ctx: ToolCtx, id?: string) {
  if (!id) return null;
  const { data } = await ctx.db.from("projects").select("id").eq("id", id).eq("user_id", ctx.userId).maybeSingle();
  return data?.id ?? null;
}
function sid() { const h = () => crypto.randomUUID().slice(0, 4).toUpperCase(); return `GG-${h()}-${h()}`; }

export function toolDefs(ctx: ToolCtx): ToolDef[] {
  return TOOLS.filter((t) => !t.available || t.available(ctx)).map((t) => {
    const schema = z.toJSONSchema(t.input) as Record<string, unknown>;
    delete schema.$schema;
    return { name: t.name, description: t.description, schema };
  });
}

/** Validates input and runs a tool with a timeout. Errors become tool results the model can explain. */
export async function runTool(name: string, input: unknown, ctx: ToolCtx): Promise<{ content: string; isError: boolean }> {
  const t = TOOLS.find((x) => x.name === name);
  if (!t || (t.available && !t.available(ctx))) return { content: JSON.stringify({ error: `Unknown or unavailable tool ${name}` }), isError: true };
  const parsed = t.input.safeParse(input);
  if (!parsed.success) return { content: JSON.stringify({ error: "Invalid input", issues: parsed.error.issues.slice(0, 5).map((x) => `${x.path.join(".")}: ${x.message}`) }), isError: true };
  try {
    const out = await Promise.race([
      t.execute(parsed.data, ctx),
      new Promise((_, rej) => setTimeout(() => rej(new Error("The tool took too long and was stopped")), t.timeoutMs || 30_000)),
    ]);
    return { content: JSON.stringify(out ?? { ok: true }).slice(0, 60_000), isError: false };
  } catch (e) {
    return { content: JSON.stringify({ error: (e as Error).message || "Tool failed" }), isError: true };
  }
}
