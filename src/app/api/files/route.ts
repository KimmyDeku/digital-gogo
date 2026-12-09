import { NextResponse } from "next/server";
import { requireUser, bad } from "@/lib/server/http";
import { extractText } from "@/lib/server/files";
import { logActivity } from "@/lib/server/log";

export const runtime = "nodejs";
const MAX = 20 * 1024 * 1024;

/** Upload a file into a project: stored privately in Supabase Storage under the user's folder, text extracted for Gogo. */
export async function POST(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file"); const projectId = String(form?.get("projectId") || "");
  if (!(file instanceof File)) return bad("No file");
  if (file.size > MAX) return bad("Files must be under 20 MB");
  const { data: proj } = await supabase.from("projects").select("id,name").eq("id", projectId).eq("user_id", user.id).maybeSingle();
  if (!proj) return bad("Project not found", 404);
  const safe = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
  const path = `${user.id}/${proj.id}/${crypto.randomUUID()}-${safe}`;
  const buf = await file.arrayBuffer();
  const { error: upErr } = await supabase.storage.from("project-files").upload(path, buf, { contentType: file.type || "application/octet-stream" });
  if (upErr) return bad("Couldn't store the file: " + upErr.message, 500);
  const text = await extractText(buf, file.type, file.name);
  const { data: row, error } = await supabase.from("project_files").insert({ user_id: user.id, project_id: proj.id, name: file.name.slice(0, 200), size_bytes: file.size, mime_type: file.type || "application/octet-stream", storage_path: path, extracted_text: text }).select("*").single();
  if (error) { await supabase.storage.from("project-files").remove([path]); return bad(error.message, 500); }
  await logActivity(supabase, user.id, { kind: "file", title: `File added to ${proj.name}: ${file.name}`, status: "completed", category: "Projects", project_id: proj.id, outcome: text ? "Gogo can read it" : "Stored; contents can't be read" });
  return NextResponse.json(row);
}

export async function DELETE(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const id = new URL(req.url).searchParams.get("id") || "";
  const { data: f } = await auth.supabase.from("project_files").select("*").eq("id", id).eq("user_id", auth.user.id).maybeSingle();
  if (!f) return bad("File not found", 404);
  await auth.supabase.storage.from("project-files").remove([f.storage_path]);
  await auth.supabase.from("project_files").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}

/** Short-lived signed download link. */
export async function GET(req: Request) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const id = new URL(req.url).searchParams.get("id") || "";
  const { data: f } = await auth.supabase.from("project_files").select("storage_path,name").eq("id", id).eq("user_id", auth.user.id).maybeSingle();
  if (!f) return bad("File not found", 404);
  const { data, error } = await auth.supabase.storage.from("project-files").createSignedUrl(f.storage_path, 60, { download: f.name });
  if (error || !data) return bad("Couldn't create a download link", 500);
  return NextResponse.redirect(new URL(data.signedUrl, req.url));
}
