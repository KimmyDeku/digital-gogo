import { NextResponse } from "next/server";
import { LOCAL_MODE } from "@/lib/local/mode";
import { localUserId } from "@/lib/local/server-client";
import { putFile } from "@/lib/local/store";

export const runtime = "nodejs";

/** Local mode only: stores a file under the signed-in user's own folder. */
export async function POST(req: Request) {
  if (!LOCAL_MODE) return NextResponse.json({ error: "Not available" }, { status: 404 });
  const uid = await localUserId(); if (!uid) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const fd = await req.formData().catch(() => null);
  const f = fd?.get("file"); const bucket = String(fd?.get("bucket") || ""); const p = String(fd?.get("path") || "");
  if (!(f instanceof File)) return NextResponse.json({ error: "No file" }, { status: 400 });
  if (f.size > 20 * 1024 * 1024) return NextResponse.json({ error: "Files must be under 20 MB" }, { status: 400 });
  try { putFile(bucket, p, Buffer.from(await f.arrayBuffer()), String(fd?.get("contentType") || f.type), uid); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
  return NextResponse.json({ path: p });
}
