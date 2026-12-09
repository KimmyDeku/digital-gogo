// Checks local mode (no Supabase) against a running app: accounts, sessions and per-user isolation.
// Run: start the app without Supabase settings (npm run dev), then: BASE=http://localhost:3000 npm run test:local
const B = process.env.BASE || "http://localhost:3000";
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const auth = async (action, body) => { const r = await fetch(B + "/api/local/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) }); return { r, j: await r.json(), cookie: (r.headers.get("set-cookie") || "").split(";")[0] }; };
const db = (cookie, spec) => fetch(B + "/api/local/db", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ filters: [], order: [], ...spec }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const id = Date.now();
const a = await auth("signup", { email: `a${id}@test.local`, password: "password-a-1", full_name: "Ann" });
const b = await auth("signup", { email: `b${id}@test.local`, password: "password-b-1", full_name: "Ben" });
ok(a.r.ok && a.cookie.startsWith("gogo_session="), "sign-up creates an account and a session cookie");
ok((await auth("signup", { email: `a${id}@test.local`, password: "password-a-1" })).j.error, "duplicate email is refused");
ok((await auth("signin", { email: `a${id}@test.local`, password: "nope-nope-1" })).j.error, "wrong password is refused");
const aid = a.j.data.user.id;
const t = await db(a.cookie, { table: "tasks", op: "insert", values: { title: "Ann's private task" }, single: "single" });
ok(t.data?.user_id === aid, "insert is stamped with the signed-in user");
ok((await db(b.cookie, { table: "tasks", op: "select" })).data.length === 0, "another user cannot read it");
ok((await db(b.cookie, { table: "tasks", op: "update", values: { title: "x" }, filters: [{ col: "id", op: "eq", val: t.data.id }] })).data.length === 0, "another user cannot change it");
ok((await db(b.cookie, { table: "tasks", op: "insert", values: { user_id: aid, title: "spoof" } })).error, "cannot write rows as someone else");
ok((await db(b.cookie, { table: "connected_services", op: "insert", values: { service: "gmail", provider: "google" } })).error, "cannot fake a connected service");
ok((await db(b.cookie, { table: "service_tokens", op: "select" })).data.length === 0, "cannot read OAuth tokens");
ok((await db(b.cookie, { table: "tasks", op: "delete" })).status === 400, "unfiltered delete is refused");
ok((await db("gogo_session=forged.123.abc", { table: "tasks", op: "select" })).status === 401, "a forged session is rejected");
ok((await db("", { table: "tasks", op: "select" })).status === 401, "signed-out requests are rejected");
