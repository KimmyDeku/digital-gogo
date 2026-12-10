// Drives the real agent loop (runAgent) through both model adapters using local mock model servers.
// Run: npm run test:agent
// Drives runAgent with mock model servers and an in-memory DB stand-in.
import http from "node:http";
// These scenarios cover the preview session window used when no browser is available.
process.env.BROWSING = "off";

const calls: { table: string; op: string; payload?: unknown }[] = [];
function mockDb() {
  const prefs = { user_id: "u1", preferred_name: "Rudo", tone: "warm", language: "English", country: "Zimbabwe", city: "Harare", timezone: "Africa/Harare", currency: "USD", date_format: "day-first", theme: "system", notify_in_app: true, notify_email: false, notify_reminders: true, notify_approvals: true, notify_scheduled: true, panels: [], panel_options: {}, onboarded: true };
  const from = (table: string) => {
    let op = "select"; let payload: unknown; let single = false;
    const q: Record<string, unknown> = {};
    const chain = new Proxy(q, {
      get(_t, k: string) {
        if (k === "then") {
          return (res: (v: unknown) => void) => {
            calls.push({ table, op, payload });
            let data: unknown = single ? null : [];
            if (op === "insert") data = { id: crypto.randomUUID(), project_id: null, title: "t" };
            else if (table === "user_preferences") data = single ? prefs : [prefs];
            else if (table === "profiles") data = { full_name: "Rudo Chikore" };
            else if (table === "conversations" && single) data = { id: "c1", project_id: null, title: "x" };
            res({ data, error: null });
          };
        }
        return (...args: unknown[]) => {
          if (["insert", "update", "upsert", "delete"].includes(k)) { op = k; payload = args[0]; }
          if (k === "single" || k === "maybeSingle") single = true;
          return chain;
        };
      },
    });
    return chain;
  };
  return { from } as never;
}

// ---- mock OpenAI-compatible server: turn 1 calls create_task, turn 2 replies with text ----
function openaiServer(port: number) {
  let n = 0;
  return http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
      const j = JSON.parse(body); n++;
      if (j.model === "bad-model") { res.writeHead(404, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: { message: "The model `bad-model` does not exist" } })); return; }
      // Like Groq: text-only user turns must be plain strings.
      if (j.messages.some((m: { role: string; content: unknown }) => m.role === "user" && typeof m.content !== "string")) { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: { message: "messages.1.content must be a string" } })); return; }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      if (n === 1) {
        if (!j.tools?.some((t: { function: { name: string } }) => t.function.name === "create_task")) throw new Error("tools missing");
        send({ choices: [{ delta: { content: "On it. " } }] });
        send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "create_task", arguments: '{"title":"Pay car insurance",' } }] } }] });
        send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"due":"2026-12-11T09:00","category":"Bills","remind_minutes_before":1440}' } }] }, finish_reason: "tool_calls" }] });
      } else {
        const toolMsg = j.messages.find((m: { role: string }) => m.role === "tool");
        if (!toolMsg || !/Fri 11 Dec/.test(toolMsg.content)) throw new Error("tool result not passed back: " + JSON.stringify(toolMsg));
        send({ choices: [{ delta: { content: "Added for Friday morning, with a reminder the day before." }, finish_reason: "stop" }] });
      }
      res.end("data: [DONE]\n\n");
    });
  }).listen(port);
}

// ---- mock Anthropic server: turn 1 calls open_browser_session, turn 2 replies ----
function anthropicServer(port: number) {
  let n = 0;
  return http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
      const j = JSON.parse(body); n++;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const ev = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      ev("message_start", { message: { id: "m" + n, type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      if (n === 1) {
        if (!j.tools?.some((t: { name: string }) => t.name === "open_browser_session")) throw new Error("tools missing");
        ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Setting that up." } });
        ev("content_block_stop", { index: 0 });
        ev("content_block_start", { index: 1, content_block: { type: "tool_use", id: "tu_1", name: "open_browser_session", input: {} } });
        ev("content_block_delta", { index: 1, delta: { type: "input_json_delta", partial_json: '{"kind":"flights","title":"Harare → Tokyo","url":"https://www.google.com/travel/flights?q=HRE%20TYO",' } });
        ev("content_block_delta", { index: 1, delta: { type: "input_json_delta", partial_json: '"fields":[{"label":"From","value":"Harare"},{"label":"To","value":"Tokyo"}]}' } });
        ev("content_block_stop", { index: 1 });
        ev("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 5 } });
      } else {
        const last = j.messages[j.messages.length - 1];
        if (last.content[0].type !== "tool_result" || !/preview_only/.test(last.content[0].content)) throw new Error("tool_result missing");
        ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Done. Tap Open live search for real fares." } });
        ev("content_block_stop", { index: 0 });
        ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
      }
      ev("message_stop", {});
      res.end();
    });
  }).listen(port);
}

const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };

async function scenario(name: string, env: Record<string, string>, check: (ev: { t: string; [k: string]: unknown }[]) => void) {
  Object.assign(process.env, env);
  const { runAgent } = await import("@/lib/agent/run");
  const events: { t: string; [k: string]: unknown }[] = [];
  calls.length = 0;
  await runAgent({ db: mockDb(), userId: "u1", email: null, conversationId: null, projectId: null, text: name, attachments: [], images: [], signal: new AbortController().signal, emit: (e) => events.push(e as never) });
  check(events);
}

(async () => {
  const s1 = openaiServer(4011), s2 = anthropicServer(4012);
  await scenario("remind me to pay insurance friday", { AI_PROVIDER: "openai", OPENAI_API_KEY: "x", OPENAI_MODEL: "m", OPENAI_BASE_URL: "http://127.0.0.1:4011/v1" }, (ev) => {
    ok(ev[0].t === "conv", "emits conversation first");
    ok(ev.some((e) => e.t === "ref" && (e.ref as { kind: string }).kind === "task"), "OpenAI adapter: tool call executed (task ref emitted)");
    ok(calls.some((c) => c.table === "tasks" && c.op === "insert" && (c.payload as { due_at: string }).due_at === "2026-12-11T07:00:00.000Z"), "due time parsed in Africa/Harare (09:00 local = 07:00 UTC)");
    const text = ev.filter((e) => e.t === "text").map((e) => e.delta).join("");
    ok(/reminder the day before/.test(text), "streams final text");
    ok(calls.some((c) => c.table === "messages" && c.op === "insert" && (c.payload as { role: string }).role === "assistant"), "assistant message persisted");
    ok(ev[ev.length - 1].t === "done", "ends with done");
  });
  await scenario("book a flight to tokyo", { AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "x", ANTHROPIC_MODEL: "claude-sonnet-5-5", ANTHROPIC_BASE_URL: "http://127.0.0.1:4012" }, (ev) => {
    const sess = ev.find((e) => e.t === "session") as { session: { sid: string; url: string; fields: unknown[] } } | undefined;
    ok(!!sess && /^GG-/.test(sess.session.sid), "Anthropic adapter: browser session emitted with session id");
    ok(!!sess?.session.url.startsWith("https://www.google.com/travel/flights"), "session keeps the real https link");
    const steps = ev.filter((e) => e.t === "step").map((e) => (e.step as { label: string }).label);
    ok(steps.some((l) => l.startsWith("Opening browser session")), "execution trace records the step");
    ok(calls.some((c) => c.table === "activity_logs" && (c.payload as { status: string }).status === "drafted"), "activity logged as drafted (not completed)");
  });
  await scenario("hello", { AI_PROVIDER: "openai", OPENAI_API_KEY: "x", OPENAI_MODEL: "bad-model", OPENAI_BASE_URL: "http://127.0.0.1:4011/v1" }, (ev) => {
    const e = ev.find((x) => x.t === "error") as { message: string } | undefined;
    ok(!!e && /doesn.t recognise the model/.test(e.message), "provider errors explain the cause (unknown model)");
  });
  // Validation: bad input is rejected before any tool runs.
  const { runTool } = await import("@/lib/agent/tools");
  const r = await runTool("create_task", { title: "" }, { db: mockDb(), userId: "u1", email: null, prefs: { timezone: "Africa/Harare" }, conv: { id: "c1", project_id: null }, connected: new Set(), step: () => ({ step: {}, done() {} }), emit() {}, refs: [], sessions: [], sources: [] } as never);
  ok(r.isError && /Invalid input/.test(r.content), "zod rejects invalid tool input");
  const r2 = await runTool("search_email", { query: "x" }, { connected: new Set() } as never);
  ok(r2.isError && /unavailable/.test(r2.content), "tools for unconnected services are unavailable");
  s1.close(); s2.close();
})();
