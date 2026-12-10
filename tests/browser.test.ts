// Drives Gogo's real browser engine (Playwright) against a local test page and checks its safety rules.
// Needs Edge, Chrome or Playwright's Chromium. Run: npm run test:browser
import http from "node:http";

const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const PAGE = `<!doctype html><title>Test shop</title><h1>Test shop</h1>
<form action="/results"><label>Destination <input name="dest"></label><button>Search</button></form>
<p>Card number <input name="cardnumber" autocomplete="cc-number" aria-label="Card number"></p>
<label>Password <input type="password" name="pw"></label><button onclick="document.title='PAID'">Pay now</button>`;

// Like Google Flights: clicking the field opens a pop-up with its own input and suggestions.
const POPUP = `<!doctype html><title>Flights</title>
<div role="combobox" aria-label="Where from?" tabindex="0" id="from" style="border:1px solid #888;width:200px;height:30px">Where from?</div>
<div id="pop" style="display:none"><input id="q" role="combobox" aria-autocomplete="list" aria-label="Search airports"><ul role="listbox" id="opts"></ul></div>
<p>Notes <input name="notes" aria-label="Notes"></p><p id="clicked"></p>
<script>
const from = document.getElementById("from"), pop = document.getElementById("pop"), q = document.getElementById("q"), opts = document.getElementById("opts");
from.onclick = () => { pop.style.display = "block"; q.value = ""; q.focus(); };
q.oninput = () => { opts.innerHTML = q.value.length > 1 ? '<li role="option">' + q.value + ' (HRE)</li><li role="option">' + q.value + ' North</li>' : ""; };
opts.onclick = (e) => { from.textContent = e.target.textContent; pop.style.display = "none"; };
document.addEventListener("click", (e) => { document.getElementById("clicked").textContent = "clicked at " + e.clientX + "," + e.clientY; });
</script>`;

(async () => {
  const site = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html", ...(req.url?.startsWith("/results") ? { "Set-Cookie": "seen=1; Path=/" } : {}) });
    if (req.url?.startsWith("/popup")) return res.end(POPUP);
    if (req.url?.startsWith("/login")) return res.end(`<!doctype html><title>Sign in</title><form><h1>Sign in</h1><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button>Sign in</button><a href="#">Forgot password?</a></form>`);
    if (req.url?.startsWith("/join")) return res.end(`<!doctype html><title>Join</title><form><h1>Create your account</h1><label>Full name <input name="name"></label><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="p1"></label><label>Confirm password <input type="password" name="p2"></label><button>Create account</button></form>`);
    if (req.url?.startsWith("/results")) return res.end(`<!doctype html><title>Results</title><p>Hotel Victoria Falls USD 120 per night</p><p>River Lodge USD 95 per night</p>`);
    res.end(PAGE);
  }).listen(4041);
  const eng = await import("@/lib/browser/engine");
  if (!eng.browserAvailable()) { console.log("SKIP no browser installed"); site.close(); return; }
  // 1. Private addresses are refused by default.
  process.env.BROWSER_ALLOW_LOCAL = "";
  let refused = false; try { eng.checkUrl("http://127.0.0.1:4041/"); } catch { refused = true; }
  ok(refused, "addresses on this computer are refused");
  try { eng.checkUrl("file:///etc/passwd"); ok(false, "file: URLs are refused"); } catch { ok(true, "file: URLs are refused"); }
  process.env.BROWSER_ALLOW_LOCAL = "1";

  const { entry } = await eng.ensureSession("user-1", "conv-1");
  const opened = await eng.actOpen(entry, "http://127.0.0.1:4041/");
  ok(opened.title === "Test shop" && opened.controls.some((c) => /field: Destination/i.test(c)), "opens a page and lists its controls");
  const typed = await eng.actType(entry, "Destination", "Victoria Falls", true);
  ok(/USD 120/.test(typed.text) && /dest=Victoria/.test(typed.url), "types into a field, submits, and reads the result");
  const focused = await eng.actRead(entry, "River");
  ok(/River Lodge USD 95/.test(focused.text) && /Showing the parts/.test(focused.note), "focus returns the relevant part of the page");
  await eng.actOpen(entry, "http://127.0.0.1:4041/");
  for (const [field, label] of [["Card number", "card numbers"], ["Password", "passwords"]]) {
    let blocked = ""; try { await eng.actType(entry, field, "1234", false); } catch (e) { blocked = (e as Error).message; }
    ok(/won.t type/.test(blocked), `refuses to type ${label}`);
  }
  // Pop-up fields (Google Flights style): type into the input that opens, pick the first suggestion.
  await eng.actOpen(entry, "http://127.0.0.1:4041/popup");
  let t0 = Date.now();
  const filled = await eng.actFill(entry, [{ field: "Where from?", text: "Harare" }, { field: "Notes", text: "window seat" }], false) as { filled: string[]; text: string };
  const fillMs = Date.now() - t0;
  ok(filled.filled.length === 2 && /Harare \(HRE\)/.test(filled.text), "fills a pop-up field and picks its suggestion, then another field, in one step");
  ok((await entry.page.inputValue('[name="notes"]')) === "window seat", "typed text lands in the right field");
  ok(fillMs < 6000, `filling two fields is quick (${fillMs} ms)`);
  // The user's own input in the session window.
  const box = await entry.page.locator('[name="notes"]').boundingBox();
  await eng.userInput(entry.sid, "user-1", { type: "click", x: box!.x + 5, y: box!.y + 5 });
  await eng.userInput(entry.sid, "user-1", { type: "key", key: "End" });
  const after = await eng.userInput(entry.sid, "user-1", { type: "type", text: " please" });
  ok((await entry.page.inputValue('[name="notes"]')) === "window seat please" && !!after && !!eng.sessionView(entry.sid, "user-1", 0)?.shot, "the user can click and type in the session window");
  // The window's live feed: the current state and picture at once, then new frames as the page changes.
  const evs: { type: string }[] = [];
  const unwatch = eng.watchSession(entry.sid, "user-1", (ev) => evs.push(ev));
  ok(!!unwatch && evs[0]?.type === "state" && evs.some((x) => x.type === "frame"), "a watching window gets the state and picture straight away");
  ok(eng.watchSession(entry.sid, "intruder", () => {}) === null, "another user can't watch the session");
  const before = evs.length; let t1 = Date.now();
  await eng.userInput(entry.sid, "user-1", { type: "scroll", dy: 300 });
  const clickMs = Date.now() - t1;
  await new Promise((r) => setTimeout(r, 400));
  ok(evs.slice(before).some((x) => x.type === "frame"), "new frames stream in as the page changes");
  ok(clickMs < 250, `your own input returns at once (${clickMs} ms)`);
  t1 = Date.now(); await eng.actRead(entry); const stepEvents = evs.slice(before).filter((x) => x.type === "state").length;
  ok(stepEvents >= 1, "Gogo's steps update the window's status as they happen");
  unwatch!();
  ok((await eng.userInput(entry.sid, "intruder", { type: "type", text: "x" })) === null, "another user can't send input");
  let goBlocked = false; try { process.env.BROWSER_ALLOW_LOCAL = ""; await eng.userInput(entry.sid, "user-1", { type: "goto", url: "http://192.168.1.1/" }); } catch { goBlocked = true; } finally { process.env.BROWSER_ALLOW_LOCAL = "1"; }
  ok(goBlocked, "the address bar can't open local-network addresses");
  t0 = Date.now(); await eng.actOpen(entry, "http://127.0.0.1:4041/"); const openMs = Date.now() - t0;
  ok(openMs < 3000, `opening a page is quick (${openMs} ms)`);
  // Sign-in and sign-up pages are recognised; email can be filled, the password never.
  const login = await eng.actOpen(entry, "http://127.0.0.1:4041/login");
  ok(login.account_form?.kind === "login", "recognises a sign-in form");
  const join = await eng.actOpen(entry, "http://127.0.0.1:4041/join");
  ok(join.account_form?.kind === "signup", "recognises a sign-up form");
  const jf = await eng.actFill(entry, [{ field: "Full name", text: "Kim Munyoro" }, { field: "Email", text: "kim@example.com" }, { field: "Password", text: "secret123" }], false) as { filled: string[]; failed?: { reason: string } };
  ok(jf.filled.length === 2 && /won.t type/.test(jf.failed?.reason || "") && (await entry.page.inputValue('[name="p1"]')) === "", "fills name and email but refuses the password");
  eng.setWaiting(entry.sid, "user-1", "Type your password, then tap I'm done");
  ok(eng.sessionView(entry.sid, "user-1", 0)?.waiting === "Type your password, then tap I'm done", "hand-over shows 'Your turn' in the window");
  await eng.userInput(entry.sid, "user-1", { type: "click", x: 5, y: 5 });
  ok(!!eng.sessionView(entry.sid, "user-1", 0)?.waiting, "the user's own clicks don't end their turn");
  await eng.actRead(entry);
  ok(eng.sessionView(entry.sid, "user-1", 0)?.waiting === "", "Gogo taking over again clears the hand-over");
  await eng.actOpen(entry, "http://127.0.0.1:4041/");
  let payBlocked = ""; try { await eng.actClick(entry, "Pay now"); } catch (e) { payBlocked = (e as Error).message; }
  ok(/doesn.t press payment/.test(payBlocked) && (await entry.page.title()) !== "PAID", "refuses to press Pay");
  const view = eng.sessionView(entry.sid, "user-1", 0);
  ok(!!view?.shot?.startsWith("data:image/jpeg;base64,") && view.log.length >= 5, "live view has a screenshot and a step log");
  ok(eng.sessionView(entry.sid, "someone-else", 0) === null, "another user can't see the session");
  const again = await eng.ensureSession("user-1", "conv-1");
  ok(!again.created && again.entry.sid === entry.sid, "a conversation keeps its browser session");
  // Finishing: a half-filled form keeps the session open; a finished search closes it and shows the results.
  await eng.actOpen(entry, "http://127.0.0.1:4041/");
  await eng.actType(entry, "Destination", "Kariba", false);
  ok(!eng.canFinish(entry), "a half-filled form keeps the session open");
  await eng.actType(entry, "Destination", "Victoria Falls", true);
  ok(eng.canFinish(entry), "after submitting, the session can be finished");
  const result = await eng.finishSession(entry, { summary: "Found 2 places to stay.", highlights: [{ title: "River Lodge · USD 95" }], questions: ["Shall I check availability for 16 Dec?"] });
  const fin = eng.sessionView(entry.sid, "user-1", 0);
  ok(!!fin && fin.status === "completed" && fin.ended === true && fin.result?.questions.length === 1 && result.url.includes("/results"), "a finished session shows completed with its results and questions");
  ok(!!fin && fin.log.every((l) => l.status !== "in_progress") && fin.log[fin.log.length - 1].label.startsWith("Session completed") && !!fin.shot, "its plan is all done, ending with 'Session completed', and its last screen is kept");
  ok(eng.activeSession("user-1", "conv-1") === null && eng.sessionView(entry.sid, "someone-else", 0) === null, "the browser is closed, and other users can't see the results");
  // Resuming: the next session carries on from the same page with the same cookies.
  const next = await eng.ensureSession("user-1", "conv-1");
  ok(next.created && next.entry.sid !== entry.sid && next.entry.resumedFrom === entry.sid, "a new session opens and knows which session it carries on from");
  const back = await eng.actRead(next.entry);
  ok(back.url.includes("/results") && /USD 120/.test(back.text) && (await next.entry.context.cookies()).some((c) => c.name === "seen"), "it reopens the last page with the same cookies");
  const nv = eng.sessionView(next.entry.sid, "user-1", 0)!;
  ok(nv.log[0].label === `Resuming from session ${entry.sid}` && nv.log.some((l) => /Reopening .* where session/.test(l.label)), "its plan shows it resumed");
  await eng.closeSession(next.entry.sid, "user-1");
  ok(eng.sessionView(next.entry.sid, "user-1", 0) === null, "closing ends the session");
  site.close(); process.exit(process.exitCode || 0);
})();
