import "server-only";
// Supabase-shaped client backed by the local store. userId scopes every query like RLS; null = admin.
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { Query } from "./query";
import { SESSION_COOKIE } from "./mode";
import { deleteAuthUser, execute, getAuthUser, getFile, listFiles, putFile, readSession, removeFiles } from "./store";

const ok = <T,>(data: T) => ({ data, error: null });
const fail = (message: string) => ({ data: null, error: { message, name: "LocalError", status: 400 } });
const toBuf = async (d: unknown): Promise<Buffer> => {
  if (Buffer.isBuffer(d)) return d;
  if (d instanceof ArrayBuffer) return Buffer.from(d);
  if (ArrayBuffer.isView(d)) return Buffer.from(d.buffer, d.byteOffset, d.byteLength);
  if (d && typeof (d as Blob).arrayBuffer === "function") return Buffer.from(await (d as Blob).arrayBuffer());
  return Buffer.from(String(d ?? ""));
};
export const fileUrl = (bucket: string, p: string, download?: string) =>
  `/api/local/file?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(p)}${download ? `&download=${encodeURIComponent(download)}` : ""}`;

export function localClient(userId: string | null, opts: { admin?: boolean } = {}): SupabaseClient {
  const scope = opts.admin ? null : userId ?? "__nobody__";
  const client = {
    from: (t: string) => new Query(t, async (spec) => execute(spec, scope)),
    storage: {
      from: (bucket: string) => ({
        upload: async (p: string, body: unknown, o?: { contentType?: string }) => {
          try { putFile(bucket, p, await toBuf(body), o?.contentType || "application/octet-stream", opts.admin ? null : userId); return ok({ path: p }); }
          catch (e) { return fail((e as Error).message); }
        },
        remove: async (paths: string[]) => { removeFiles(bucket, paths, opts.admin ? null : userId); return ok(paths.map((name) => ({ name }))); },
        list: async (prefix: string) => ok(listFiles(bucket, prefix)),
        createSignedUrl: async (p: string, _ttl: number, o?: { download?: string }) => getFile(bucket, p) ? ok({ signedUrl: fileUrl(bucket, p, o?.download) }) : fail("Object not found"),
        getPublicUrl: (p: string) => ({ data: { publicUrl: fileUrl(bucket, p) } }),
      }),
    },
    auth: {
      getUser: async () => ok({ user: userId ? getAuthUser(userId) : null }),
      signOut: async () => { try { (await cookies()).delete(SESSION_COOKIE); } catch { /* not in a request */ } return { error: null }; },
      exchangeCodeForSession: async () => fail("Email links aren't used in local mode."),
      verifyOtp: async () => fail("Email links aren't used in local mode."),
      admin: {
        getUserById: async (id: string) => ok({ user: getAuthUser(id) }),
        deleteUser: async (id: string) => { deleteAuthUser(id); return ok({ user: null }); },
      },
    },
  };
  return client as unknown as SupabaseClient;
}

/** The signed-in local user id from the session cookie, or null. */
export async function localUserId(): Promise<string | null> {
  try { return readSession((await cookies()).get(SESSION_COOKIE)?.value); } catch { return null; }
}
