import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { listEvents } from "@/lib/integrations/adapters";

export const runtime = "nodejs";

/** Upcoming events from the user's connected calendar. Returns connected:false when none is connected. */
export async function GET(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const hours = Math.min(24 * 14, Math.max(1, Number(new URL(req.url).searchParams.get("hours")) || 48));
  const { data } = await auth.supabase.from("connected_services").select("service").eq("user_id", auth.user.id).eq("status", "connected").in("service", ["google_calendar", "outlook"]);
  const via = data?.find((s) => s.service === "google_calendar") ? "google_calendar" : data?.length ? "outlook" : null;
  if (!via) return NextResponse.json({ connected: false, events: [] });
  try {
    const events = await listEvents(auth.user.id, via, new Date().toISOString(), new Date(Date.now() + hours * 3600_000).toISOString());
    return NextResponse.json({ connected: true, via, events });
  } catch (e) { return NextResponse.json({ connected: true, via, events: [], error: (e as Error).message }); }
}
