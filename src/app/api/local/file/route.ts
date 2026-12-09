import { NextResponse } from "next/server";
import { LOCAL_MODE } from "@/lib/local/mode";
import { localUserId } from "@/lib/local/server-client";
import { getFile } from "@/lib/local/store";

export const runtime = "nodejs";

/** Local mode only: serves avatars (public) and project files (owner only). */
export async function GET(req: Request) {
  if (!LOCAL_MODE) return new NextResponse("Not found", { status: 404 });
  const u = new URL(req.url); const bucket = u.searchParams.get("bucket") || ""; const p = u.searchParams.get("path") || "";
  if (bucket !== "avatars") { const uid = await localUserId(); if (!uid || p.split("/")[0] !== uid) return new NextResponse("Not found", { status: 404 }); }
  let f; try { f = getFile(bucket, p); } catch { f = null; }
  if (!f) return new NextResponse("Not found", { status: 404 });
  const name = u.searchParams.get("download");
  const headers: Record<string, string> = { "Content-Type": f.type, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" };
  if (name) headers["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
  else if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) headers["Content-Disposition"] = "attachment";
  return new NextResponse(new Uint8Array(f.buf), { headers });
}
