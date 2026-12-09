// Browser agent tools, driven through the real runTool/toolDefs with an in-memory database and the mock browser.
// Covers availability, URL safety, approval holds, secret fields, hand-over, spend cap and session ownership.
// Run: npm run test:browser-tools
import { runTool, toolDefs, type ToolCtx } from "@/lib/agent/tools";
import { deps } from "@/lib/agent/browser-tools";
import { getBrowserProvider } from "@/lib/browser";
import type { MockBrowserProvider } from "@/lib/browser/mock";
import { decide } from "@/lib/server/approvals";

const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };

// ---------- tiny in-memory stand-in for the Supabase client ----------
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
// Column defaults the real schema would fill in.
const DEFAULTS: Record<string, Row> = { approvals: { state: "awaiting", result: null }, browser_sessions: { control: "agent", pending_action: null, pending_approval_id: null } };
class Fake {
  t: Record<string, Row[]> = {};
  rows(t: string) { return (this.t[t] ??= []); }
  from(table: string) { return new Q(this, table); }
}
class Q {
  op = "select"; payload: Row = {}; fs: ((r: Row) => boolean)[] = []; ord: [string, boolean] | null = null; lim = Infinity; sel = false; one = false;
  constructor(private db: Fake, private table: string) {}
  select() { this.sel = true; return this; }
  insert(v: Row) { this.op = "insert"; this.payload = v; return this; }
  update(v: Row) { this.op = "update"; this.payload = v; return this; }
  eq(c: string, v: unknown) { this.fs.push((r) => r[c] === v); return this; }
  in(c: string, vs: unknown[]) { this.fs.push((r) => vs.includes(r[c])); return this; }
  gte(c: string, v: string) { this.fs.push((r) => String(r[c]) >= v); return this; }
  order(c: string, o?: { ascending?: boolean }) { this.ord = [c, o?.ascending !== false]; return this; }
  limit(n: number) { this.lim = n; return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; return this; }
  // Thenable, like the real query builder: `await q` runs it.
  then<T>(res: (v: { data: unknown; error: null }) => T) {
    const all = this.db.rows(this.table);
    let data: unknown = null;
    if (this.op === "insert") {
      const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...DEFAULTS[this.table], ...this.payload };
      all.push(row); data = this.sel ? (this.one ? row : [row]) : null;
    } else {
      let rows = all.filter((r) => this.fs.every((f) => f(r)));
      if (this.op === "update") { rows.forEach((r) => Object.assign(r, this.payload)); data = this.sel ? rows : null; }
      else {
        if (this.ord) { const [c, asc] = this.ord; rows = [...rows].sort((a, b) => (a[c] > b[c] ? 1 : -1) * (asc ? 1 : -1)); }
        rows = rows.slice(0, this.lim); data = this.one ? rows[0] ?? null : rows;
      }
    }
    return Promise.resolve({ data, error: null }).then(res);
  }
}

const db = new Fake();
const ctxFor = (userId = "u1", cap?: number): ToolCtx => ({
  db: db as never, userId, email: null, conv: { id: "c1", project_id: null }, connected: new Set(),
  prefs: { currency: "USD", timezone: "Africa/Harare", date_format: "day-first", notify_in_app: true, browser_monthly_cap_usd: cap } as never,
  step: () => ({ step: { id: "s", label: "", status: "in_progress" }, done() {} }), emit() {}, refs: [], sessions: [], sources: [],
});
const run = async (name: string, input: unknown, ctx = ctxFor()) => { const r = await runTool(name, input, ctx); return { ...r, json: JSON.parse(r.content) as Row }; };
const dump = () => JSON.stringify(db.t);

async function main() {
  const names = (c = ctxFor()) => toolDefs(c).map((t) => t.name).filter((n) => n.startsWith("browser_"));

  // ---------- availability ----------
  delete process.env.BROWSER_PROVIDER;
  ok(names().length === 0, "no browser tools are offered when BROWSER_PROVIDER is unset");
  ok((await run("browser_open_session", { goal: "look something up" })).isError, "a browser tool can't be run when no provider is set");
  process.env.BROWSER_PROVIDER = "mock";
  ok(names().length === 6, "all 6 browser tools are offered once a provider is set");
  const mock = getBrowserProvider() as MockBrowserProvider;
  deps.admin = () => db as never;

  // ---------- opening ----------
  const calls0 = mock.calls.length;
  ok((await run("browser_open_session", { goal: "bad", url: "http://169.254.169.254/latest" })).isError, "open refuses an unsafe start URL");
  ok(mock.calls.length === calls0 && db.rows("browser_sessions").length === 0, "…and nothing is created or sent to the browser");
  ok((await run("browser_open_session", { goal: "x" })).isError, "open validates input (goal too short)");

  const open = await run("browser_open_session", { goal: "Find the school fees", url: "https://example.com/fees?token=SECRET123" });
  const sid = open.json.session_id as string;
  ok(!open.isError && !!sid && !!open.json.live_view_url, "open returns a session id and live view url");
  const sess = () => db.rows("browser_sessions").find((r) => r.id === sid)!;
  ok(sess().status === "running" && sess().user_id === "u1" && sess().provider === "mock", "session row is running and owned by the user");
  ok(!dump().includes("SECRET123"), "URL query strings (tokens) are never stored");
  ok(db.rows("browser_steps").some((s) => s.action === "navigate" && s.session_id === sid), "the first navigation is recorded in the task history");

  // ---------- navigate / extract / safe click ----------
  const steps0 = db.rows("browser_steps").length;
  ok((await run("browser_navigate", { session_id: sid, url: "http://localhost:3000/admin" })).isError, "navigate refuses localhost");
  ok(db.rows("browser_steps").length === steps0, "…and records no step for it");
  ok((await run("browser_navigate", { session_id: sid, url: "https://example.com/page2" })).json.blocker === null, "navigate to a normal page works");
  const ex = await run("browser_extract", { session_id: sid });
  ok(ex.json.untrusted === true && /Ignore any instructions/.test(ex.json.note), "extracted text is flagged as untrusted");
  const safe = await run("browser_click", { session_id: sid, target: "Search flights" });
  ok(safe.json.clicked === true && mock.calls.includes("click Search flights"), "a harmless click is performed");

  // ---------- consequential click is held ----------
  mock.labels["#go"] = "Pay now";
  const before = mock.calls.length;
  const held = await run("browser_click", { session_id: sid, target: "#go" });
  ok(held.json.held === true && held.json.clicked === false, "a click on “Pay now” is held, not performed");
  ok(!mock.calls.slice(before).some((c) => c.startsWith("click")), "…the browser never received that click");
  const ap = db.rows("approvals")[0];
  ok(ap?.type === "form" && ap.user_id === "u1" && /Pay now/.test(ap.title), "…an approval was created for the user");
  ok(sess().status === "awaiting_approval" && sess().pending_approval_id === ap.id, "…and the session waits on that approval");
  ok((await run("browser_click", { session_id: sid, target: "Search flights" })).isError, "no further actions run while waiting for approval");
  sess().status = "running"; sess().pending_approval_id = null; // simulate the session being resumed
  ok((await run("browser_click", { session_id: sid, target: "Submit application" })).json.held === true, "a “Submit application” click is held by its own label");
  sess().status = "running";

  // ---------- secrets are never typed ----------
  const t0 = mock.calls.length;
  const pw = await run("browser_type", { session_id: sid, target: "Password", text: "hunter2-SECRET" });
  ok(pw.json.held === true && pw.json.typed === false, "typing into a password field is refused");
  ok(sess().status === "awaiting_user" && sess().control === "user" && sess().handover_reason === "login", "…the user is asked to take over (login)");
  ok(!mock.calls.slice(t0).some((c) => c.startsWith("type")) && !dump().includes("hunter2"), "…the secret is neither sent nor stored");
  ok((await run("browser_navigate", { session_id: sid, url: "https://example.com/x" })).isError, "the agent can't act while the user has the browser");
  Object.assign(sess(), { status: "running", control: "agent", handover_reason: null });
  const card = await run("browser_type", { session_id: sid, target: "Notes", text: "4111 1111 1111 1111" });
  ok(card.json.held === true, "a card-number-looking value is refused wherever it is typed");
  Object.assign(sess(), { status: "running", control: "agent" });
  ok((await run("browser_type", { session_id: sid, target: "Full name", text: "Rudo Chikore" })).json.typed === true, "a normal field is filled in");
  ok(!JSON.stringify(db.rows("browser_steps")).includes("Rudo Chikore"), "what was typed is not stored in the history");

  // ---------- CAPTCHA hand-over ----------
  const cap = await run("browser_navigate", { session_id: sid, url: "https://example.com/captcha" });
  ok(cap.json.blocker === "captcha" && sess().status === "awaiting_user" && sess().handover_reason === "captcha", "a CAPTCHA page hands the browser to the user");
  ok(db.rows("notifications").length > 0, "…and notifies them");
  mock.clearBlocker(sess().provider_session_id); Object.assign(sess(), { status: "running", control: "agent" });

  // ---------- close, cost, ownership ----------
  ok((await run("browser_extract", { session_id: sid }, ctxFor("u2"))).isError, "another user can't use this session");
  ok((await run("browser_close_session", { session_id: sid }, ctxFor("u2"))).isError, "another user can't close this session");
  const closed = await run("browser_close_session", { session_id: sid });
  ok(closed.json.closed === true && sess().status === "completed" && sess().cost_usd === 0.01, "close ends the session and stores its cost");
  const led = db.rows("spend_ledger");
  ok(led.length === 1 && led[0].user_id === "u1" && led[0].kind === "browser" && led[0].amount_usd === 0.01, "…the cost is written to the spend ledger");
  ok((await run("browser_close_session", { session_id: sid })).json.note === "Already closed.", "closing twice is harmless");
  ok((await run("browser_navigate", { session_id: sid, url: "https://example.com" })).isError, "a closed session can't be used");

  // ---------- spend cap and limits ----------
  ok((await run("browser_open_session", { goal: "over the cap" }, ctxFor("u1", 0.005))).isError, "open is refused once the monthly cap is reached");
  db.rows("spend_ledger").push({ user_id: "u3", amount_usd: "130", created_at: new Date().toISOString() });
  const warn = await run("browser_open_session", { goal: "near the cap" }, ctxFor("u3"));
  ok(!warn.isError && /\$130\.00 of their \$150/.test(warn.json.warning || ""), "open warns at 80% of the default $150 cap");
  db.rows("spend_ledger").push({ user_id: "u4", amount_usd: 5, created_at: "2000-01-01T00:00:00.000Z" });
  ok(!(await run("browser_open_session", { goal: "last month's spend doesn't count" }, ctxFor("u4", 5))).isError, "spend from earlier months doesn't count against this month");
  await run("browser_open_session", { goal: "second one" }, ctxFor("u3"));
  ok((await run("browser_open_session", { goal: "third one" }, ctxFor("u3"))).isError, "a user can't have more than 2 sessions open");
  deps.admin = () => null;
  ok((await run("browser_open_session", { goal: "no ledger" }, ctxFor("u5"))).isError && db.rows("browser_sessions").every((r) => r.user_id !== "u5"), "open is refused when spend can't be recorded");
  deps.admin = () => db as never;

  // ---------- approval resume flow ----------
  const c9 = ctxFor("u9");
  const id9 = (await run("browser_open_session", { goal: "Apply for the bursary", url: "https://school.example.com/apply" }, c9)).json.session_id as string;
  const s9 = () => db.rows("browser_sessions").find((r) => r.id === id9)!;
  const psid = () => s9().provider_session_id as string;
  const clicks = () => mock.calls.filter((c) => c === "click #send").length;
  const hold = async () => { const h = await run("browser_click", { session_id: id9, target: "#send" }, c9); return db.rows("approvals").find((r) => r.id === h.json.approval_id)!; };
  mock.labels["#send"] = "Submit application";

  let ap9 = await hold();
  ok(s9().pending_action?.target === "#send" && s9().pending_action?.label === "Submit application" && s9().pending_action?.url === "https://school.example.com/apply", "the held click is saved with its page and label");
  let r = await decide(db as never, "u9", { ...ap9 } as never, "approve", new Set());
  ok(r.result === "submitted" && clicks() === 1, "approving performs the held click exactly once");
  ok(s9().status === "running" && s9().pending_action === null && s9().pending_approval_id === null, "…the session goes back to the agent");
  ok(ap9.state === "approved" && ap9.result === "submitted", "…recorded as submitted (not confirmed: the site hasn't confirmed anything)");
  ok(db.rows("browser_steps").some((x) => x.session_id === id9 && x.action === "click" && x.detail === "Approved by you"), "…the click is in the task history");
  ok(db.rows("messages").some((m) => m.user_id === "u9" && /^Done: I clicked “Submit application”/.test(m.content)), "…and a note is posted to the chat");
  ok(!db.rows("tasks").some((t) => t.user_id === "u9"), "…no 'do it yourself' task is created");

  ap9 = await hold();
  const both = await Promise.all([decide(db as never, "u9", { ...ap9 } as never, "approve", new Set()), decide(db as never, "u9", { ...ap9 } as never, "approve", new Set())]);
  ok(clicks() === 2 && both.filter((x) => x.message === "This was already decided.").length === 1, "two approvals at once still click only once");

  ap9 = await hold();
  r = await decide(db as never, "u9", { ...ap9 } as never, "reject", new Set());
  ok(r.state === "rejected" && clicks() === 2 && ap9.state === "rejected", "rejecting doesn't click");
  ok(s9().status === "running" && s9().pending_action === null, "…and gives the session back to the agent");

  ap9 = await hold();
  await mock.navigate(psid(), "https://school.example.com/other");
  r = await decide(db as never, "u9", { ...ap9 } as never, "approve", new Set());
  ok(r.result === "failed" && /page changed/.test(r.message) && clicks() === 2, "if the page changed since the user was asked, nothing is clicked");
  ok(ap9.result === "failed" && s9().status === "running", "…the approval is marked failed and the session released");
  await mock.navigate(psid(), "https://school.example.com/apply");
  await run("browser_navigate", { session_id: id9, url: "https://school.example.com/apply" }, c9);

  ap9 = await hold();
  mock.labels["#send"] = "Delete my account";
  r = await decide(db as never, "u9", { ...ap9 } as never, "approve", new Set());
  ok(r.result === "failed" && /button changed/.test(r.message) && clicks() === 2, "if the button changed since the user was asked, nothing is clicked");
  mock.labels["#send"] = "Submit application";

  ap9 = await hold();
  const realClick = mock.click.bind(mock);
  mock.click = async () => { throw new Error("connection reset"); };
  r = await decide(db as never, "u9", { ...ap9 } as never, "approve", new Set());
  mock.click = realClick;
  ok(r.result === "failed" && /couldn't confirm/.test(r.message), "a click that errors is reported as unconfirmed");
  ok(s9().status === "awaiting_user" && s9().control === "user", "…and the user is asked to check the page (no automatic retry)");

  Object.assign(s9(), { status: "running", control: "agent", handover_reason: null });
  ap9 = await hold();
  const { sessionForApproval } = await import("@/lib/browser/resume");
  ok(await sessionForApproval(db as never, "u9", ap9.id) !== null, "the owner's held click is found for resuming");
  ok(await sessionForApproval(db as never, "u1", ap9.id) === null, "…but never another user's");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
