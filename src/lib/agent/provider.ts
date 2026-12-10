import "server-only";
// Model-provider abstraction. The agent loop only sees these neutral types, so providers are swappable
// with AI_PROVIDER (anthropic | openai). Add a provider by implementing ModelProvider.
import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/lib/env";

export type Part =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; content: string; isError?: boolean };
export interface Msg { role: "user" | "assistant"; parts: Part[] }
export interface ToolDef { name: string; description: string; schema: Record<string, unknown> }
export interface TurnResult { text: string; toolCalls: { id: string; name: string; input: unknown }[]; stop: "end" | "tool" | "max_tokens" }
export interface TurnArgs { system: string; messages: Msg[]; tools: ToolDef[]; signal: AbortSignal; onText: (delta: string) => void }
export interface ModelProvider { name: string; model: string; turn(a: TurnArgs): Promise<TurnResult> }

export class ProviderError extends Error {
  constructor(message: string, public retryable: boolean, public userMessage: string, public retryAfterMs?: number) { super(message); }
}

// ---------- Anthropic ----------
class AnthropicProvider implements ModelProvider {
  name = "anthropic"; model = env.anthropicModel();
  private client = new Anthropic({ apiKey: env.anthropicKey(), baseURL: env.anthropicBase() || undefined, maxRetries: 2, timeout: 120_000 });
  async turn({ system, messages, tools, signal, onText }: TurnArgs): Promise<TurnResult> {
    const msgs: Anthropic.MessageParam[] = messages.map((m) => ({
      role: m.role,
      content: m.parts.map((p): Anthropic.ContentBlockParam => {
        if (p.type === "text") return { type: "text", text: p.text || " " };
        if (p.type === "image") return { type: "image", source: { type: "base64", media_type: p.mediaType as "image/png", data: p.data } };
        if (p.type === "tool_call") return { type: "tool_use", id: p.id, name: p.name, input: p.input ?? {} };
        return { type: "tool_result", tool_use_id: p.id, content: p.content, is_error: p.isError };
      }),
    }));
    try {
      const stream = this.client.messages.stream({
        model: this.model, max_tokens: 4096, system: [{ type: "text", text: system }], messages: msgs,
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as Anthropic.Tool.InputSchema })),
      }, { signal });
      stream.on("text", (d) => onText(d));
      const final = await stream.finalMessage();
      const text = final.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
      const toolCalls = final.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, input: b.input }));
      return { text, toolCalls, stop: final.stop_reason === "tool_use" ? "tool" : final.stop_reason === "max_tokens" ? "max_tokens" : "end" };
    } catch (e) { throw normalize(e); }
  }
}

// ---------- OpenAI-compatible (OpenAI, Azure OpenAI, OpenRouter, local servers…) ----------
class OpenAICompatProvider implements ModelProvider {
  name = "openai"; model = env.openaiModel();
  async turn({ system, messages, tools, signal, onText }: TurnArgs): Promise<TurnResult> {
    const out: Record<string, unknown>[] = [{ role: "system", content: system }];
    for (const m of messages) {
      const results = m.parts.filter((p) => p.type === "tool_result") as Extract<Part, { type: "tool_result" }>[];
      results.forEach((r) => out.push({ role: "tool", tool_call_id: r.id, content: r.content }));
      const calls = m.parts.filter((p) => p.type === "tool_call") as Extract<Part, { type: "tool_call" }>[];
      const content = m.parts.filter((p) => p.type === "text" || p.type === "image").map((p) =>
        p.type === "text" ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${(p as { mediaType: string }).mediaType};base64,${(p as { data: string }).data}` } });
      if (m.role === "assistant") out.push({ role: "assistant", content: content.map((c) => (c as { text?: string }).text || "").join("") || null, ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}) });
      // Text-only turns are sent as a plain string: many OpenAI-compatible services (e.g. Groq) reject content arrays for non-vision models.
      else if (content.length) out.push({ role: "user", content: content.every((c) => c.type === "text") ? content.map((c) => (c as { text: string }).text).join("\n\n") : content });
    }
    let r: Response;
    try {
      r = await fetch(`${env.openaiBase()}/chat/completions`, {
        method: "POST", signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.openaiKey()}` },
        body: JSON.stringify({ model: this.model, stream: true, max_tokens: 4096, messages: out, tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })) }),
      });
    } catch (e) { throw normalize(e); }
    if (!r.ok || !r.body) {
      const raw = await r.text().catch(() => "");
      let detail = raw; try { const j = JSON.parse(raw); detail = j.error?.message || j.message || raw; } catch { /* not JSON */ }
      detail = String(detail).replace(/\s+/g, " ").slice(0, 300);
      console.error(`[gogo] model provider error: HTTP ${r.status} from ${env.openaiBase()} (model ${this.model}): ${detail}`);
      const msg =
        r.status === 401 || r.status === 403 ? "The AI service rejected the API key. Check OPENAI_API_KEY in .env.local." :
        r.status === 404 || /model.*(not exist|not found|decommissioned)|does not exist/i.test(detail) ? `The AI service doesn't recognise the model “${this.model}”. Change OPENAI_MODEL in .env.local to one it offers.` :
        r.status === 413 || /too large|tokens per minute|context length/i.test(detail) ? "The request was too large for this model or plan. Try a model with higher limits, or start a new conversation." :
        r.status === 429 ? "The AI service is busy or you've hit your plan's rate limit. Wait a minute and try again." :
        /tool|function/i.test(detail) ? `This model had trouble using Gogo's tools. Try another model that supports tool use. (${detail.slice(0, 160)})` :
        `The AI service returned an error (${r.status}): ${detail.slice(0, 200) || "no details"}`;
      // Rate limits (e.g. Groq's free tier) say how long to wait: "try again in 7.5s" or a retry-after header.
      const m = detail.match(/try again in\s*(?:(\d+)m)?([\d.]+)(ms|s)/i); const ra = Number(r.headers.get("retry-after"));
      const wait = m ? (Number(m[1] || 0) * 60_000 + Number(m[2]) * (m[3] === "ms" ? 1 : 1000)) + 500 : ra ? ra * 1000 + 300 : undefined;
      throw new ProviderError(`HTTP ${r.status}: ${detail}`, r.status === 429 || r.status >= 500, msg, wait);
    }
    let text = ""; let finish = ""; const calls: { id: string; name: string; args: string }[] = [];
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue; const data = line.slice(5).trim(); if (data === "[DONE]") continue;
        try {
          const j = JSON.parse(data); const ch = j.choices?.[0]; if (!ch) continue;
          if (ch.delta?.content) { text += ch.delta.content; onText(ch.delta.content); }
          for (const tc of ch.delta?.tool_calls || []) {
            const c = (calls[tc.index] ||= { id: "", name: "", args: "" });
            if (tc.id) c.id = tc.id; if (tc.function?.name) c.name += tc.function.name; if (tc.function?.arguments) c.args += tc.function.arguments;
          }
          if (ch.finish_reason) finish = ch.finish_reason;
        } catch { /* ignore malformed chunk */ }
      }
    }
    const toolCalls = calls.filter(Boolean).map((c) => { let input: unknown = {}; try { input = JSON.parse(c.args || "{}"); } catch { input = { __invalid_json: c.args }; } return { id: c.id, name: c.name, input }; });
    return { text, toolCalls, stop: toolCalls.length ? "tool" : finish === "length" ? "max_tokens" : "end" };
  }
}

function normalize(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  if (!/abort/i.test(String((e as Error)?.message))) console.error("[gogo] model provider error:", (e as Error)?.message || e);
  const err = e as { name?: string; status?: number; message?: string };
  if (err?.name === "AbortError" || /aborted/i.test(err?.message || "")) return new ProviderError("aborted", false, "Stopped.");
  const s = err?.status ?? 0;
  if (s === 401 || s === 403) return new ProviderError(err.message || "auth", false, "The AI service rejected the server's API key. Check the provider settings.");
  if (s === 429) return new ProviderError(err.message || "rate", true, "The AI service is busy. Try again in a moment.");
  if (s === 529 || s >= 500) return new ProviderError(err.message || "server", true, "The AI service had a problem. Try again in a moment.");
  if (s === 400 && /too long|too large|context/i.test(err.message || "")) return new ProviderError(err.message || "", false, "This conversation is too long for Gogo to read at once. Start a new conversation.");
  return new ProviderError(err?.message || "unknown", true, "Gogo lost the connection to the AI service. Send your message again.");
}

/** True when no model key is set: Gogo then runs the scripted PreviewProvider. */
export const previewMode = () => (env.aiProvider() === "openai" ? !env.openaiKey() || !env.openaiModel() : !env.anthropicKey());

export async function getProvider(): Promise<ModelProvider> {
  if (previewMode()) { const { PreviewProvider } = await import("./preview"); return new PreviewProvider(); }
  return env.aiProvider() === "openai" ? new OpenAICompatProvider() : new AnthropicProvider();
}
