import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, bad } from "@/lib/server/http";
import { userInput } from "@/lib/browser/engine";

export const runtime = "nodejs";

const Input = z.discriminatedUnion("type", [
  z.object({ type: z.literal("zoom"), level: z.number().min(0.25).max(3) }),
  z.object({ type: z.literal("click"), x: z.number(), y: z.number() }),
  z.object({ type: z.literal("type"), text: z.string().min(1).max(500) }),
  z.object({ type: z.literal("key"), key: z.string().max(20) }),
  z.object({ type: z.literal("scroll"), dy: z.number() }),
  z.object({ type: z.literal("goto"), url: z.string().min(1).max(2000) }),
  z.object({ type: z.literal("back") }),
]);

/** The user's own clicks, typing and scrolling in the live session window, sent to Gogo's browser. */
export async function POST(req: Request, { params }: { params: Promise<{ sid: string }> }) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { sid } = await params;
  const p = Input.safeParse(await req.json().catch(() => null)); if (!p.success) return bad("Invalid input");
  try {
    const v = await userInput(sid, auth.user.id, p.data);
    if (!v) return NextResponse.json({ ended: true }, { status: 404 });
    return NextResponse.json(v, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return bad((e as Error).message.split("\n")[0]); }
}
