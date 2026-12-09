// Browser adapter tests: URL safety, provider factory, and the mock provider's contract.
// Run: npm run test:browser
import { assertSafeUrl, BrowserError, getBrowserProvider, type BrowserProvider } from "@/lib/browser";
import { MockBrowserProvider } from "@/lib/browser/mock";

const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const throws = (f: () => unknown) => { try { f(); return false; } catch (e) { return e instanceof BrowserError; } };
const rejects = async (p: Promise<unknown>) => { try { await p; return false; } catch (e) { return e instanceof BrowserError; } };
const signal = new AbortController().signal;

async function main() {

  // ---------- assertSafeUrl ----------
  ok(assertSafeUrl("https://example.com/a?b=1") === "https://example.com/a?b=1", "allows a public https url");
  ok(assertSafeUrl("http://sub.example.co.za") === "http://sub.example.co.za/", "allows http and normalises");
  for (const bad of [
    "file:///etc/passwd", "javascript:alert(1)", "data:text/html,hi", "ftp://example.com", "not a url", "",
    "http://localhost:3000", "http://app.localhost", "http://intranet", "http://db.internal", "http://printer.local",
    "http://127.0.0.1", "http://10.0.0.5", "http://172.16.0.1", "http://172.31.255.255", "http://192.168.1.1",
    "http://169.254.169.254/latest/meta-data", "http://0.0.0.0", "http://100.64.0.1", "http://[::1]/", "http://[fd00::1]/", "http://[::ffff:127.0.0.1]/",
    "https://user:pass@example.com",
  ]) ok(throws(() => assertSafeUrl(bad)), `blocks ${JSON.stringify(bad)}`);
  ok(assertSafeUrl("http://172.32.0.1") === "http://172.32.0.1/", "does not over-block 172.32.x (outside the private range)");

  // ---------- factory ----------
  const prev = process.env.BROWSER_PROVIDER;
  delete process.env.BROWSER_PROVIDER;
  ok(throws(() => getBrowserProvider()), "factory refuses when BROWSER_PROVIDER is unset");
  process.env.BROWSER_PROVIDER = "browserbase";
  ok(throws(() => getBrowserProvider()), "factory refuses a vendor that isn't registered yet");
  process.env.BROWSER_PROVIDER = "mock";
  ok(getBrowserProvider().name === "mock", "factory returns the mock outside production");
  if (prev === undefined) delete process.env.BROWSER_PROVIDER; else process.env.BROWSER_PROVIDER = prev;

  // ---------- mock provider contract ----------
  const mock = new MockBrowserProvider();
  const b: BrowserProvider = mock; // call through the interface, as the agent will
  const { providerSessionId: id, liveViewUrl } = await b.createSession({ signal });
  ok(!!id && !!liveViewUrl, "createSession returns an id and a live view url");

  let page = await b.navigate(id, "https://example.com/fees", { signal });
  ok(page.url === "https://example.com/fees" && page.blocker === null, "navigate returns page state with no blocker");
  ok(await rejects(b.navigate(id, "http://169.254.169.254", { signal })), "navigate refuses unsafe urls");
  ok(!mock.calls.some((c) => c.includes("169.254")), "refused navigation is never sent to the browser");

  page = await b.navigate(id, "https://example.com/captcha", { signal });
  ok(page.blocker === "captcha", "a CAPTCHA page reports the captcha blocker");
  ok((await b.state(id, { signal })).blocker === "captcha", "state still reports the blocker until the user clears it");
  mock.clearBlocker(id);
  ok((await b.state(id, { signal })).blocker === null, "blocker clears after the user takes over");
  ok((await b.navigate(id, "https://example.com/2fa", { signal })).blocker === "2fa", "2fa page reports the 2fa blocker");
  ok((await b.navigate(id, "https://example.com/login", { signal })).blocker === "login", "login page reports the login blocker");

  await b.type(id, "#password", "hunter2-SECRET", { sensitive: true, signal });
  ok(mock.calls.some((c) => c === "type #password [sensitive]"), "sensitive typing is recorded without its text");
  ok(!JSON.stringify(mock.calls).includes("hunter2"), "sensitive text never appears in the call log");

  ok((await b.extract(id, { maxChars: 5, signal })).length === 5, "extract honours maxChars");
  await b.upload(id, "#file", { name: "id.pdf", mimeType: "application/pdf", data: new Uint8Array([1]) }, { signal });
  ok(mock.calls.includes("upload #file id.pdf"), "upload is recorded");
  ok((await b.screenshot(id, { signal })).mediaType === "image/png", "screenshot returns an image");

  const { costUsd } = await b.closeSession(id);
  ok(costUsd > 0, "closeSession returns a cost for the spend ledger");
  ok(await rejects(b.navigate(id, "https://example.com", { signal })), "a closed session cannot be used");
  ok(await rejects(b.state("mock-999", { signal })), "an unknown session id is rejected");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
