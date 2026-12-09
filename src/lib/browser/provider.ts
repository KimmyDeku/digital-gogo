import "server-only";
// Cloud-browser abstraction. The agent tools only see these neutral types, so the vendor
// (Browserbase, Steel, self-hosted Playwright, ...) is swappable with BROWSER_PROVIDER.
// Add a vendor by implementing BrowserProvider and registering it in getBrowserProvider().

/** Why a session needs the user. Mirrors browser_sessions.handover_reason. */
export type Blocker = "captcha" | "2fa" | "login" | "other";

export interface PageState {
  url: string;
  title: string;
  /** Set when the page needs the user (CAPTCHA, 2FA code, login). The runner must pause and hand over. */
  blocker: Blocker | null;
}
export interface SessionInfo {
  providerSessionId: string;
  /** URL of the vendor's live view, shown in SessionWindow. Absent if the vendor has none. */
  liveViewUrl?: string;
}
export interface UploadFile { name: string; mimeType: string; data: Uint8Array }
export interface Screenshot { mediaType: "image/png" | "image/jpeg"; data: string /* base64 */ }

export interface BrowserProvider {
  name: string;
  createSession(a: { signal: AbortSignal }): Promise<SessionInfo>;
  navigate(id: string, url: string, a: { signal: AbortSignal }): Promise<PageState>;
  /** Optional: the real accessible label of the element `target` resolves to, so safety checks see what a click would really do. */
  describeTarget?(id: string, target: string, a: { signal: AbortSignal }): Promise<string>;
  click(id: string, target: string, a: { signal: AbortSignal }): Promise<PageState>;
  /** `sensitive` text (passwords, codes) must never be logged or echoed back by the provider. */
  type(id: string, target: string, text: string, a: { sensitive?: boolean; signal: AbortSignal }): Promise<PageState>;
  /** Visible text of the page, or of `selector` when given. Truncated to maxChars. */
  extract(id: string, a: { selector?: string; maxChars?: number; signal: AbortSignal }): Promise<string>;
  upload(id: string, target: string, file: UploadFile, a: { signal: AbortSignal }): Promise<PageState>;
  screenshot(id: string, a: { signal: AbortSignal }): Promise<Screenshot>;
  state(id: string, a: { signal: AbortSignal }): Promise<PageState>;
  /** Ends the session. Returns the cost so the caller can record it in spend_ledger. */
  closeSession(id: string): Promise<{ costUsd: number }>;
}

export class BrowserError extends Error {
  constructor(message: string, public retryable: boolean, public userMessage: string) { super(message); }
}

// ---------- URL safety ----------
// The model chooses where the browser goes, so block anything that isn't the public web:
// non-http(s) schemes, localhost, private/link-local/metadata IPs and internal hostnames.
const BLOCKED_HOST = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;

function isPrivateIPv4(h: string): boolean {
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
function isPrivateIPv6(h: string): boolean {
  const x = h.toLowerCase();
  return x === "::" || x === "::1" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80")
    || x.startsWith("::ffff:"); // IPv4-mapped: refuse rather than parse
}

/** Returns the normalised URL, or throws BrowserError if it is not safe to open. */
export function assertSafeUrl(raw: string): string {
  const bad = (why: string) => new BrowserError(`blocked url: ${why}`, false, "Gogo can only open public web pages (http or https).");
  let u: URL;
  try { u = new URL(raw); } catch { throw bad("unparseable"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw bad(`scheme ${u.protocol}`);
  if (u.username || u.password) throw bad("credentials in url");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_HOST.test(host) || !host.includes(".") && !host.includes(":")) throw bad("internal host");
  if (isPrivateIPv4(host) || (host.includes(":") && isPrivateIPv6(host))) throw bad("private address");
  return u.toString();
}
