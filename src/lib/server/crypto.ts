import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";
import { LOCAL_MODE } from "@/lib/local/mode";
import { localSecret } from "@/lib/local/store";

/** True when tokens can be encrypted: TOKEN_ENCRYPTION_KEY, or in local mode a key derived from the local store. */
export const encryptionReady = () => env.tokenKey().length >= 32 || LOCAL_MODE;
function key() {
  const k = env.tokenKey() || (LOCAL_MODE ? "local:" + localSecret() : "");
  if (k.length < 32) throw new Error("TOKEN_ENCRYPTION_KEY must be at least 32 characters");
  return createHash("sha256").update(k).digest();
}
/** AES-256-GCM. Output: base64(iv | tag | ciphertext). */
export function encrypt(plain: string) {
  const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}
export function decrypt(blob: string) {
  const b = Buffer.from(blob, "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
export const randomToken = (n = 24) => randomBytes(n).toString("base64url");
