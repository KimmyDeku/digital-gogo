import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { watchSession, type StreamEvent } from "@/lib/browser/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Live feed for the session window (Server-Sent Events): "state" when the status, steps, address or zoom
 *  change, "frame" with the newest picture of the page whenever it changes, and "end" when the session closes. */
export async function GET(req: Request, { params }: { params: Promise<{ sid: string }> }) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { sid } = await params;
  const enc = new TextEncoder();
  let stop: (() => void) | null = null; let ping: ReturnType<typeof setInterval> | null = null; let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(ctl) {
      const close = () => { if (closed) return; closed = true; stop?.(); if (ping) clearInterval(ping); try { ctl.close(); } catch { /* already closed */ } };
      const send = (ev: StreamEvent) => {
        if (closed) return;
        if (ev.type === "end") { try { ctl.enqueue(enc.encode("event: end\ndata: {}\n\n")); } catch { /* gone */ } return close(); }
        const data = ev.type === "frame" ? JSON.stringify({ shot: ev.shot, at: ev.at }) : JSON.stringify(ev.view);
        try { ctl.enqueue(enc.encode(`event: ${ev.type}\ndata: ${data}\n\n`)); } catch { close(); }
      };
      stop = watchSession(sid, auth.user.id, send);
      if (!stop) { ctl.enqueue(enc.encode("event: end\ndata: {\"missing\":true}\n\n")); return close(); }
      ping = setInterval(() => { try { ctl.enqueue(enc.encode(": ping\n\n")); } catch { close(); } }, 15_000);
      req.signal.addEventListener("abort", close);
    },
    cancel() { closed = true; stop?.(); if (ping) clearInterval(ping); },
  });
  return new NextResponse(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}
