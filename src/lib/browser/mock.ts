import "server-only";
// Deterministic in-memory browser for development and tests. Never used in production (see getBrowserProvider).
// A URL containing "captcha", "2fa" or "login" reports the matching blocker until clearBlocker() is called.
import { assertSafeUrl, BrowserError, type Blocker, type BrowserProvider, type PageState, type Screenshot, type SessionInfo, type UploadFile } from "./provider";

interface Sess { url: string; title: string; blocked: Blocker | null; log: string[]; closed: boolean }
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export class MockBrowserProvider implements BrowserProvider {
  name = "mock";
  /** Every call, in order. Never contains `sensitive` text. Tests assert on this. */
  calls: string[] = [];
  private sessions = new Map<string, Sess>();
  private n = 0;

  private get(id: string): Sess {
    const s = this.sessions.get(id);
    if (!s || s.closed) throw new BrowserError("no such session", false, "That browser session has ended.");
    return s;
  }
  private page(s: Sess): PageState { return { url: s.url, title: s.title, blocker: s.blocked }; }
  private detect(url: string): Blocker | null {
    return /captcha/i.test(url) ? "captcha" : /2fa/i.test(url) ? "2fa" : /login/i.test(url) ? "login" : null;
  }

  async createSession(): Promise<SessionInfo> {
    const id = `mock-${++this.n}`;
    this.sessions.set(id, { url: "about:blank", title: "", blocked: null, log: [], closed: false });
    this.calls.push(`create ${id}`);
    return { providerSessionId: id, liveViewUrl: `https://mock.invalid/live/${id}` };
  }
  async navigate(id: string, url: string): Promise<PageState> {
    const s = this.get(id); const safe = assertSafeUrl(url);
    s.url = safe; s.title = new URL(safe).hostname; s.blocked = this.detect(safe);
    this.calls.push(`navigate ${safe}`);
    return this.page(s);
  }
  /** Test helper: map a target to the label a real page would show (e.g. "#go" -> "Pay now"). */
  labels: Record<string, string> = {};
  async describeTarget(_id: string, target: string): Promise<string> { return this.labels[target] ?? target; }
  async click(id: string, target: string): Promise<PageState> { const s = this.get(id); this.calls.push(`click ${target}`); return this.page(s); }
  async type(id: string, target: string, _text: string, a: { sensitive?: boolean }): Promise<PageState> {
    const s = this.get(id); this.calls.push(`type ${target}${a.sensitive ? " [sensitive]" : ""}`); return this.page(s);
  }
  async extract(id: string, a: { selector?: string; maxChars?: number }): Promise<string> {
    const s = this.get(id); this.calls.push(`extract ${a.selector ?? "page"}`);
    return `Mock text of ${s.url}`.slice(0, a.maxChars ?? 20_000);
  }
  async upload(id: string, target: string, file: UploadFile): Promise<PageState> {
    const s = this.get(id); this.calls.push(`upload ${target} ${file.name}`); return this.page(s);
  }
  async screenshot(id: string): Promise<Screenshot> { this.get(id); return { mediaType: "image/png", data: PNG_1PX }; }
  async state(id: string): Promise<PageState> { return this.page(this.get(id)); }
  async closeSession(id: string): Promise<{ costUsd: number }> {
    const s = this.get(id); s.closed = true; this.calls.push(`close ${id}`);
    return { costUsd: 0.01 };
  }

  /** Test helper: simulate the user solving the CAPTCHA / entering the 2FA code. */
  clearBlocker(id: string) { this.get(id).blocked = null; }
}
