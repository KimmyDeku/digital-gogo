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
const sql = readFileSync(new URL("../supabase/migrations/0001_init.sql", import.meta.url), "utf8").replace(/create extension[^;]+;/, "");
await db.exec(sql);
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
await db.exec(`delete from auth.users where id='${A}'`);
ok((await db.query("select count(*)::int n from public.tasks")).rows[0].n === 0, "deleting a user cascades to their data");
