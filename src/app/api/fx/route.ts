import { NextResponse } from "next/server";
import { requireUser, bad } from "@/lib/server/http";
import { convert } from "@/lib/server/fx";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const u = new URL(req.url); const amount = Number(u.searchParams.get("amount") || "1");
  const from = u.searchParams.get("from") || "USD", to = u.searchParams.get("to") || "ZAR";
  if (!Number.isFinite(amount)) return bad("Invalid amount");
  try { return NextResponse.json(await convert(amount, from, to)); }
  catch (e) { return bad((e as Error).message, 502); }
}
