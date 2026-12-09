import { NextResponse } from "next/server";
import { LOCAL_MODE } from "@/lib/local/mode";
import { localUserId } from "@/lib/local/server-client";
import { execute } from "@/lib/local/store";
import type { QuerySpec } from "@/lib/local/query";

export const runtime = "nodejs";

/** Local mode only: runs a browser query against the local store, scoped to the signed-in user. */
export async function POST(req: Request) {
  if (!LOCAL_MODE) return NextResponse.json({ error: "Not available" }, { status: 404 });
  const uid = await localUserId();
  if (!uid) return NextResponse.json({ data: null, error: { message: "Not signed in" } }, { status: 401 });
  const spec = (await req.json().catch(() => null)) as QuerySpec | null;
  if (!spec || typeof spec.table !== "string" || !["select", "insert", "update", "upsert", "delete"].includes(spec.op) || !Array.isArray(spec.filters) || !Array.isArray(spec.order))
    return NextResponse.json({ data: null, error: { message: "Invalid query" } }, { status: 400 });
  // An update or delete must be narrowed by at least one filter, as PostgREST requires.
  if ((spec.op === "update" || spec.op === "delete") && !spec.filters.length) return NextResponse.json({ data: null, error: { message: "A filter is required" } }, { status: 400 });
  return NextResponse.json(execute(spec, uid));
}
