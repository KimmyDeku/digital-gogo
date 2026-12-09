import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, bad } from "@/lib/server/http";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { disconnect } from "@/lib/integrations/oauth";
import { LOCAL_MODE, SESSION_COOKIE } from "@/lib/local/mode";

export const runtime = "nodejs";

/** Permanently deletes the account. All rows cascade from auth.users; stored files are removed first. */
export async function DELETE(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const p = z.object({ confirm: z.literal("DELETE") }).safeParse(await req.json().catch(() => null));
  if (!p.success) return bad("Type DELETE to confirm");
  const admin = supabaseAdmin(); if (!admin) return bad("Account deletion needs SUPABASE_SERVICE_ROLE_KEY on the server.", 500);
  const uid = auth.user.id;
  const { data: svcs } = await admin.from("connected_services").select("service").eq("user_id", uid);
  for (const s of svcs || []) await disconnect(uid, s.service).catch(() => {});
  for (const bucket of ["project-files", "avatars"]) {
    const { data: files } = await admin.from("project_files").select("storage_path").eq("user_id", uid);
    const paths = bucket === "project-files" ? (files || []).map((f) => f.storage_path) : [];
    if (bucket === "avatars") { const { data: list } = await admin.storage.from("avatars").list(uid); (list || []).forEach((f) => paths.push(`${uid}/${f.name}`)); }
    if (paths.length) await admin.storage.from(bucket).remove(paths);
  }
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) return bad(error.message, 500);
  await auth.supabase.auth.signOut();
  const res = NextResponse.json({ ok: true });
  if (LOCAL_MODE) res.cookies.delete(SESSION_COOKIE);
  return res;
}
