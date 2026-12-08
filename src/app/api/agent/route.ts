import { z } from "zod";
import { requireUser, bad } from "@/lib/server/http";
import { runAgent, type IncomingImage } from "@/lib/agent/run";
import { extractText } from "@/lib/server/files";
import { nextRun } from "@/lib/dates";
import type { Attachment } from "@/lib/types";
import type { AgentEvent } from "@/lib/agent/tools";

export const runtime = "nodejs";
export const maxDuration = 300;

const Body = z.object({
  conversationId: z.string().uuid().nullish(),
  projectId: z.string().uuid().nullish(),
  automationId: z.string().uuid().nullish(),
  text: z.string().max(20_000).default(""),
  attachments: z.array(z.object({
    name: z.string().max(200), kind: z.enum(["image", "text", "pdf", "file"]),
    mediaType: z.string().max(100).optional(), data: z.string().max(14_000_000).optional(), text: z.string().max(200_000).optional(),
  })).max(5).default([]),
});

export async function POST(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("Invalid request");
  const b = parsed.data;
  let text = b.text.trim();

  // Saved routine run: compose the instruction server-side from the user's own automation.
  if (b.automationId) {
    const { data: a } = await supabase.from("automations").select("*").eq("id", b.automationId).eq("user_id", user.id).single();
    if (!a) return bad("Routine not found", 404);
    const { data: p } = await supabase.from("user_preferences").select("timezone").eq("user_id", user.id).single();
    text = `Run my saved routine “${a.name}”.\n\nInstructions: ${a.instructions}${a.required_inputs?.length ? `\nInputs: ${a.required_inputs.join(", ")}` : ""}\n\nPermission: ${a.permission === "draft_only" ? "only prepare drafts" : "ask me before anything consequential"}.${text ? "\n\n" + text : ""}`;
    await supabase.from("automations").update({ last_run_at: new Date().toISOString(), next_run_at: nextRun(a, p?.timezone || "UTC", Date.now() + 60_000) }).eq("id", a.id);
  }
  if (!text && !b.attachments.length) return bad("Say something to Gogo first");

  const images: IncomingImage[] = []; const attachments: Attachment[] = [];
  for (const a of b.attachments) {
    if (a.kind === "image" && a.data && /^image\/(jpeg|png|gif|webp)$/.test(a.mediaType || "")) {
      if (a.data.length > 7_000_000) return bad(`${a.name} is too large. Images must be under 5 MB.`);
      images.push({ mediaType: a.mediaType!, data: a.data, name: a.name }); attachments.push({ name: a.name, kind: "image", mediaType: a.mediaType });
    } else if (a.kind === "pdf" && a.data) {
      const buf = Buffer.from(a.data, "base64");
      const t = await extractText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, "application/pdf", a.name);
      attachments.push({ name: a.name, kind: "pdf", excerpt: t ? t.slice(0, 20_000) : "(This PDF has no readable text.)" });
    } else if (a.kind === "text") attachments.push({ name: a.name, kind: "text", excerpt: (a.text || "").slice(0, 20_000) });
    else attachments.push({ name: a.name, kind: "file", excerpt: "(This file type can't be read.)" });
  }

  const enc = new TextEncoder();
  const ctl = new AbortController();
  req.signal.addEventListener("abort", () => ctl.abort());
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: AgentEvent) => { try { controller.enqueue(enc.encode(JSON.stringify(e) + "\n")); } catch { /* client gone */ } };
      try {
        await runAgent({ db: supabase, userId: user.id, email: user.email ?? null, conversationId: b.conversationId ?? null, projectId: b.projectId ?? null, text, attachments, images, signal: ctl.signal, emit, trigger: b.automationId ? "automation" : "chat" });
      } catch (e) {
        emit({ t: "error", message: (e as Error).message || "Gogo couldn't handle that request." });
      } finally { try { controller.close(); } catch { /* closed */ } }
    },
    cancel() { ctl.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
