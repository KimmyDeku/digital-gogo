import "server-only";
// The agent loop: intent → context → plan/tool selection → execution → approval checkpoints →
// verification (tools report real outcomes) → result → activity logging.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Attachment, BrowserSession, Message, MessageMeta, Ref, RunStep, StepStatus } from "@/lib/types";
import { trunc } from "@/lib/dates";
import { logActivity } from "@/lib/server/log";
import { buildContext } from "./prompt";
import { warmUp } from "@/lib/browser/engine";
import { getProvider, ProviderError, type Msg, type Part } from "./provider";
import { autoFinish, runTool, toolDefs, type AgentEvent, type StepHandle, type ToolCtx } from "./tools";

export interface IncomingImage { mediaType: string; data: string; name: string }
export interface RunInput {
  db: SupabaseClient; userId: string; email: string | null;
  conversationId: string | null; projectId: string | null;
  text: string; attachments: Attachment[]; images: IncomingImage[];
  trigger?: "chat" | "automation"; signal: AbortSignal; emit: (e: AgentEvent) => void;
}

const MAX_ROUNDS = 14;

export async function runAgent(inp: RunInput): Promise<{ conversationId: string; messageId: string | null }> {
  const { db, userId, emit, signal } = inp;
  // Start the browser now, while the AI is still thinking, so a first browsing step doesn't wait for it.
  warmUp();

  // 1. Conversation + user message
  let conv: { id: string; project_id: string | null; title: string };
  if (inp.conversationId) {
    const { data } = await db.from("conversations").select("id,project_id,title").eq("id", inp.conversationId).eq("user_id", userId).single();
    if (!data) throw new Error("Conversation not found");
    conv = data;
  } else {
    let projectId = inp.projectId;
    if (projectId) { const { data } = await db.from("projects").select("id").eq("id", projectId).eq("user_id", userId).maybeSingle(); projectId = data?.id ?? null; }
    const title = trunc(inp.text || inp.attachments[0]?.name || "New conversation", 60);
    const { data, error } = await db.from("conversations").insert({ user_id: userId, project_id: projectId, title }).select("id,project_id,title").single();
    if (error || !data) throw new Error(error?.message || "Couldn't start a conversation");
    conv = data;
  }
  emit({ t: "conv", id: conv.id, title: conv.title });
  const { error: mErr } = await db.from("messages").insert({ user_id: userId, conversation_id: conv.id, role: "user", content: inp.text, attachments: inp.attachments });
  if (mErr) throw new Error(mErr.message);

  // 2. Run bookkeeping
  const runTitle = trunc(inp.text || "your request", 70);
  const { data: run } = await db.from("agent_runs").insert({ user_id: userId, conversation_id: conv.id, title: runTitle, trigger: inp.trigger || "chat" }).select("id").single();
  const steps: RunStep[] = []; let chain = Promise.resolve();
  const persist = (fn: () => PromiseLike<unknown>) => { chain = chain.then(() => fn()).then(() => undefined, (e) => console.error("step persist", e)); };
  const addStep = (label: string, status: StepStatus = "in_progress"): StepHandle => {
    const step: RunStep = { id: crypto.randomUUID(), label, status };
    const pos = steps.length; steps.push(step); emit({ t: "step", step: { ...step } });
    if (run) persist(() => db.from("agent_run_steps").insert({ id: step.id, user_id: userId, run_id: run.id, position: pos, label, status }));
    return {
      step,
      done(st = "completed", detail, newLabel) {
        step.status = st; if (detail) step.detail = detail; if (newLabel) step.label = newLabel;
        emit({ t: "step", step: { ...step } });
        if (run) persist(() => db.from("agent_run_steps").update({ status: st, detail: step.detail ?? null, label: step.label }).eq("id", step.id));
      },
    };
  };
  const understand = addStep("Understanding your request");
  const finishUnderstand = () => { if (understand.step.status === "in_progress") understand.done(); };

  const refs: Ref[] = [], sessions: BrowserSession[] = [], sources: { title: string; url: string }[] = [];
  let text = ""; let error: string | null = null; let note: string | null = null; let stopped = false;
  let providerName = "", modelName = "";

  try {
    // 3. Context retrieval
    const context = await buildContext(db, userId, conv.project_id);
    const ctx: ToolCtx = {
      db, userId, email: inp.email, prefs: context.prefs, conv: { id: conv.id, project_id: conv.project_id }, connected: context.connected,
      step: (l) => { finishUnderstand(); return addStep(l); },
      emit: (e) => { if (e.t !== "step") finishUnderstand(); emit(e); }, refs, sessions, sources,
    };
    const { data: hist } = await db.from("messages").select("*").eq("conversation_id", conv.id).eq("user_id", userId).order("created_at", { ascending: false }).limit(31);
    const history = ((hist || []) as Message[]).reverse();
    const msgs: Msg[] = history.map((m, i) => {
      const last = i === history.length - 1;
      if (m.role === "user") {
        let c = m.content;
        (m.attachments || []).forEach((a) => { c += `\n[Attached ${a.kind}: ${a.name}]` + (a.excerpt ? `\n${a.excerpt}` : ""); });
        const parts: Part[] = [{ type: "text", text: c.trim() || "(attachment)" }];
        if (last) inp.images.forEach((im) => parts.unshift({ type: "image", mediaType: im.mediaType, data: im.data }));
        return { role: "user", parts };
      }
      let c = m.content;
      const meta = m.meta || {};
      if (meta.refs?.length) c += "\n[Actions taken: " + meta.refs.map((r) => `${r.kind} ${r.label || ""} (${r.id})`).join("; ") + "]";
      if (meta.sessions?.length) c += "\n[Sessions shown: " + meta.sessions.map((s) => `${s.sid} ${s.title}`).join("; ") + "]";
      if (meta.error) c += `\n[This reply was interrupted: ${meta.error}]`;
      return { role: "assistant", parts: [{ type: "text", text: c.trim() || "(no reply)" }] };
    });
    // Collapse consecutive same-role turns (providers require alternation).
    const convo: Msg[] = [];
    for (const m of msgs) { const prev = convo[convo.length - 1]; if (prev && prev.role === m.role) prev.parts.push(...m.parts); else convo.push(m); }
    if (convo[0]?.role === "assistant") convo.shift();

    const provider = await getProvider(); providerName = provider.name; modelName = provider.model;
    const tools = toolDefs(ctx);

    // 4. Plan / select tools / execute, round by round
    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (signal.aborted) { stopped = true; break; }
      // Keep the request small: older tool results (e.g. pages already read) are shortened.
      for (let i = 0; i < convo.length - 1; i++) for (const p of convo[i].parts) if (p.type === "tool_result" && p.content.length > 900) p.content = p.content.slice(0, 900) + " …(shortened)";
      let roundText = "";
      let result;
      for (let attempt = 0; ; attempt++) {
        try {
          result = await provider.turn({ system: context.system, messages: convo, tools, signal, onText: (d) => { roundText += d; finishUnderstand(); emit({ t: "text", delta: d }); } });
          break;
        } catch (e) {
          const pe = e instanceof ProviderError ? e : new ProviderError(String(e), false, "Something went wrong.");
          if (pe.message === "aborted" || signal.aborted) { stopped = true; break; }
          if (pe.retryable && !roundText && attempt < 3) { await new Promise((r) => setTimeout(r, Math.min(pe.retryAfterMs ?? 1500 * (attempt + 1), 25_000))); continue; }
          throw pe;
        }
      }
      if (stopped || !result) break;
      if (result.text) text += (text && !text.endsWith("\n") ? "\n\n" : "") + result.text;
      if (result.stop === "max_tokens") note = "This reply was cut short. Ask Gogo to continue.";
      if (!result.toolCalls.length) break;
      if (result.text && round < MAX_ROUNDS - 1) emit({ t: "text", delta: "\n\n" });

      convo.push({ role: "assistant", parts: [...(result.text ? [{ type: "text" as const, text: result.text }] : []), ...result.toolCalls.map((c) => ({ type: "tool_call" as const, id: c.id, name: c.name, input: c.input }))] });
      const results: Part[] = [];
      for (const c of result.toolCalls) {
        if (signal.aborted) { stopped = true; break; }
        const r = await runTool(c.name, c.input, ctx);
        results.push({ type: "tool_result", id: c.id, content: r.content, isError: r.isError });
      }
      if (stopped) break;
      convo.push({ role: "user", parts: results });
      if (round === MAX_ROUNDS - 1) note = "Gogo reached its step limit for one reply. Ask it to carry on.";
    }
    // A finished browser task ends its session, and the window shows the results and Gogo's questions.
    if (!stopped && !signal.aborted && !note && providerName !== "preview") await autoFinish(ctx, text).catch((e) => console.error("[gogo] finishing session", e));
  } catch (e) {
    error = e instanceof ProviderError ? e.userMessage : (e as Error).message || "Something went wrong.";
    if (inp.trigger !== "chat") console.error("agent run failed", e);
  }
  finishUnderstand();
  if (stopped) { error = null; note = "Stopped. Anything Gogo had already done is kept."; }
  else if (providerName === "preview" && !error) note = "Preview reply: no AI key is set, so this answer was scripted. Everything shown was really created. Add ANTHROPIC_API_KEY to .env.local for full answers.";
  for (const s of steps) if (s.status === "in_progress") { s.status = stopped ? "blocked" : "failed"; s.detail = stopped ? "Stopped by you" : "Didn't finish"; emit({ t: "step", step: { ...s } }); }
  await chain;

  // 5. Result + logging
  const waiting = steps.some((s) => s.status === "waiting");
  const runStatus = error ? "failed" : stopped ? "stopped" : waiting ? "waiting" : "done";
  const meta: MessageMeta = { refs, sessions, sources };
  if (steps.length > 1) meta.run = { title: runTitle, status: runStatus, steps };
  if (error) meta.error = error; if (note) meta.note = note;
  const { data: msg } = await db.from("messages").insert({ user_id: userId, conversation_id: conv.id, role: "assistant", content: text, meta }).select("id").single();
  await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conv.id).eq("user_id", userId);
  if (run) await db.from("agent_runs").update({ status: runStatus === "done" ? "completed" : runStatus, finished_at: new Date().toISOString(), error, provider: providerName, model: modelName, message_id: msg?.id ?? null }).eq("id", run.id);
  if (error) await logActivity(db, userId, { kind: "run", title: "Request didn't finish: " + runTitle, status: "failed", conversation_id: conv.id, outcome: error });
  if (error) emit({ t: "error", message: error });
  emit({ t: "done", messageId: msg?.id ?? "" });
  return { conversationId: conv.id, messageId: msg?.id ?? null };
}
