// Applies the real migration to an in-process Postgres (PGlite) and checks Row Level Security isolation.
// Run: npm run test:rls
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const db = new PGlite();
// Minimal stand-ins for Supabase's auth/storage schemas and roles.
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
alter table storage.objects enable row level security;
create publication supabase_realtime;
`);
for (const file of ["0001_init.sql", "0002_browser_agent.sql", "0003_browser_pending_action.sql"]) {
  const sql = readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8").replace(/create extension[^;]+;/, "");
  await db.exec(sql);
}
await db.exec(`grant usage on schema public to authenticated; grant all on all tables in schema public to authenticated;`);
const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
await db.exec(`insert into auth.users (id,email,raw_user_meta_data) values ('${A}','a@x.com','{"full_name":"Rudo Chikore"}'),('${B}','b@x.com','{}');`);
const as = async (uid, q) => { await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${uid}',false);`); try { return await db.query(q); } finally { await db.exec("reset role;"); } };
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };

ok((await db.query("select preferred_name from public.user_preferences where user_id=$1", [A])).rows[0]?.preferred_name === "Rudo", "signup trigger creates profile + preferences");
await as(A, `insert into public.tasks (user_id,title) values ('${A}','A task')`);
await as(A, `insert into public.projects (user_id,name) values ('${A}','A project')`);
ok((await as(B, "select * from public.tasks")).rows.length === 0, "user B cannot read user A's tasks");
ok((await as(A, "select * from public.tasks")).rows.length === 1, "user A reads own task");
let blocked = false; try { await as(B, `insert into public.tasks (user_id,title) values ('${A}','spoof')`); } catch { blocked = true; }
ok(blocked, "user B cannot insert rows as user A");
const upd = await as(B, "update public.tasks set title='hacked' returning id");
ok(upd.rows.length === 0, "user B cannot update user A's task");
const pid = (await db.query("select id from public.projects")).rows[0].id;
blocked = false; try { await as(B, `insert into public.conversations (user_id,project_id,title) values ('${B}','${pid}','x')`); } catch { blocked = true; }
ok(blocked, "user B cannot attach a conversation to user A's project");
blocked = false; try { await as(A, `insert into public.service_tokens (user_id,provider,access_token_enc) values ('${A}','google','x')`); } catch { blocked = true; }
ok(blocked, "users cannot write OAuth tokens directly");
ok((await as(A, "select * from public.service_tokens")).rows.length === 0, "users cannot read OAuth tokens");
blocked = false; try { await as(A, `insert into public.connected_services (user_id,service,provider) values ('${A}','gmail','google')`); } catch { blocked = true; }
ok(blocked, "users cannot fake a connected service");
blocked = false; try { await as(A, `insert into public.tasks (user_id,title,priority) values ('${A}','x','urgent')`); } catch { blocked = true; }
ok(blocked, "check constraints reject invalid values");
// ---------- browser agent tables (0002) ----------
const fails = async (uid, q) => { try { await as(uid, q); return false; } catch { return true; } };
const sid = (await as(A, `insert into public.browser_sessions (user_id,goal,project_id) values ('${A}','Find fees',(select id from public.projects limit 1)) returning id`)).rows[0].id;
await as(A, `insert into public.browser_steps (user_id,session_id,position,action,target) values ('${A}','${sid}',1,'navigate','https://example.com')`);
// The server (service role / superuser here) records spend and vault entries.
await db.exec(`insert into public.spend_ledger (user_id,session_id,kind,amount_usd) values ('${A}','${sid}','browser',0.42)`);
await db.exec(`insert into public.session_vault (user_id,site,secret_enc) values ('${A}','example.com','enc')`);

ok((await as(A, "select * from public.browser_sessions")).rows.length === 1, "user A reads own browser session");
ok((await as(B, "select * from public.browser_sessions")).rows.length === 0, "user B cannot read user A's browser sessions");
ok((await as(B, "select * from public.browser_steps")).rows.length === 0, "user B cannot read user A's browser steps");
ok((await as(B, "update public.browser_sessions set status='stopped' returning id")).rows.length === 0, "user B cannot update user A's browser session");
ok((await as(B, "delete from public.browser_sessions returning id")).rows.length === 0, "user B cannot delete user A's browser session");
ok(await fails(B, `insert into public.browser_sessions (user_id,goal) values ('${A}','spoof')`), "user B cannot create a browser session as user A");
ok(await fails(B, `insert into public.browser_sessions (user_id,project_id) values ('${B}','${pid}')`), "user B cannot attach a browser session to user A's project");
ok(await fails(B, `insert into public.browser_steps (user_id,session_id,position,action) values ('${B}','${sid}',2,'click')`), "user B cannot add steps to user A's session");
ok(await fails(A, `insert into public.browser_sessions (user_id,status) values ('${A}','hacking')`), "browser session status check constraint rejects invalid values");
ok(await fails(A, `insert into public.browser_sessions (user_id,control) values ('${A}','nobody')`), "browser session control check constraint rejects invalid values");
ok(await fails(A, `insert into public.browser_steps (user_id,session_id,position,action) values ('${A}','${sid}',1,'click')`), "step positions are unique within a session");

// spend_ledger: readable by the owner only, never writable by users (so the cap can't be edited client-side).
ok((await as(A, "select * from public.spend_ledger")).rows.length === 1, "user A reads own spend");
ok((await as(B, "select * from public.spend_ledger")).rows.length === 0, "user B cannot read user A's spend");
ok(await fails(A, `insert into public.spend_ledger (user_id,kind,amount_usd) values ('${A}','browser',0)`), "users cannot write to the spend ledger");
ok((await as(A, "update public.spend_ledger set amount_usd=0 returning id")).rows.length === 0, "users cannot edit the spend ledger");
ok((await as(A, "delete from public.spend_ledger returning id")).rows.length === 0, "users cannot delete from the spend ledger");
// Run as the server (RLS bypassed) so this exercises the check constraint itself, not RLS.
blocked = false; try { await db.exec(`insert into public.spend_ledger (user_id,kind,amount_usd) values ('${A}','browser',-1)`); } catch { blocked = true; }
ok(blocked, "spend amounts cannot be negative (check constraint)");

// session_vault: service role only.
ok((await as(A, "select * from public.session_vault")).rows.length === 0, "users cannot read the session vault");
ok(await fails(A, `insert into public.session_vault (user_id,site,secret_enc) values ('${A}','evil.com','x')`), "users cannot write to the session vault");
ok((await as(A, "update public.session_vault set secret_enc='x' returning id")).rows.length === 0, "users cannot edit the session vault");

// monthly cap lives in user_preferences: owner-editable setting, but not negative.
ok(await fails(A, `update public.user_preferences set browser_monthly_cap_usd=-5 where user_id='${A}'`), "monthly cap cannot be negative");
ok((await db.query("select browser_monthly_cap_usd::int c from public.user_preferences where user_id=$1", [A])).rows[0].c === 150, "monthly cap defaults to 150");

await db.exec(`delete from auth.users where id='${A}'`);
ok((await db.query("select count(*)::int n from public.tasks")).rows[0].n === 0, "deleting a user cascades to their data");
ok((await db.query("select (select count(*) from public.browser_sessions)+(select count(*) from public.browser_steps)+(select count(*) from public.spend_ledger)+(select count(*) from public.session_vault) as n")).rows[0].n == 0, "deleting a user cascades to browser sessions, steps, spend and vault");
