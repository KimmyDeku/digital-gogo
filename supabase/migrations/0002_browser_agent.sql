-- Digital Gogo: Autonomous Browser Agent (pilot)
-- Provider-agnostic: provider-specific ids live in text columns, so the cloud-browser
-- vendor can be chosen or swapped without another migration.

-- ---------- browser_sessions ----------
create table public.browser_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid references public.agent_runs(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  workflow text not null default 'research' check (workflow in ('research','form','bantu')),
  goal text not null default '',
  status text not null default 'starting'
    check (status in ('starting','running','paused','awaiting_approval','awaiting_user','completed','stopped','failed')),
  control text not null default 'agent' check (control in ('agent','user')),  -- who holds the wheel (Take Over)
  provider text,                 -- e.g. 'browserbase', 'steel', 'playwright'
  provider_session_id text,
  live_view_url text,
  current_url text,
  pending_approval_id uuid references public.approvals(id) on delete set null,
  handover_reason text check (handover_reason in ('captcha','2fa','login','other')),
  cost_usd numeric(10,4) not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
create index browser_sessions_user_idx on public.browser_sessions (user_id, started_at desc);

-- ---------- browser_steps (task history) ----------
create table public.browser_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.browser_sessions(id) on delete cascade,
  position int not null,
  action text not null check (action in ('navigate','click','type','extract','upload','wait','approval','handover','other')),
  target text,                   -- URL or element description; never contains secrets
  detail text,
  status text not null default 'completed' check (status in ('in_progress','completed','blocked','failed')),
  screenshot_path text,          -- optional storage path
  created_at timestamptz not null default now(),
  unique (session_id, position)
);

-- ---------- spend_ledger ----------
create table public.spend_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.browser_sessions(id) on delete set null,
  kind text not null check (kind in ('browser','model','other')),
  amount_usd numeric(10,4) not null check (amount_usd >= 0),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index spend_ledger_month_idx on public.spend_ledger (user_id, created_at desc);

-- ---------- spending cap (per user, monthly) ----------
alter table public.user_preferences
  add column browser_monthly_cap_usd numeric(10,2) not null default 150
    check (browser_monthly_cap_usd >= 0);

-- ---------- session_vault (server only) ----------
-- Encrypted per-site credentials / cookies (AES-GCM via src/lib/server/crypto.ts).
-- RLS is on with no policies, so only the service role can read or write it.
create table public.session_vault (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  site text not null check (char_length(site) between 1 and 255),
  label text not null default '',
  secret_enc text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, site)
);

-- ---------- triggers ----------
create trigger browser_sessions_touch before update on public.browser_sessions
  for each row execute function public.touch_updated_at();
create trigger session_vault_touch before update on public.session_vault
  for each row execute function public.touch_updated_at();

-- A step, spend row or session may only point at the caller's own session / project / conversation.
create or replace function public.check_browser_refs() returns trigger language plpgsql as $$
begin
  -- Branch by table first: plpgsql fails if "new" is asked for a column the table doesn't have.
  if tg_table_name in ('browser_steps','spend_ledger') then
    if new.session_id is not null
       and not exists (select 1 from public.browser_sessions s where s.id = new.session_id and s.user_id = new.user_id) then
      raise exception 'session does not belong to user';
    end if;
  elsif tg_table_name = 'browser_sessions' then
    if new.project_id is not null
       and not exists (select 1 from public.projects p where p.id = new.project_id and p.user_id = new.user_id) then
      raise exception 'project does not belong to user';
    end if;
    if new.conversation_id is not null
       and not exists (select 1 from public.conversations c where c.id = new.conversation_id and c.user_id = new.user_id) then
      raise exception 'conversation does not belong to user';
    end if;
  end if;
  return new;
end $$;
create trigger browser_sessions_refs before insert or update on public.browser_sessions
  for each row execute function public.check_browser_refs();
create trigger browser_steps_refs before insert or update on public.browser_steps
  for each row execute function public.check_browser_refs();
create trigger spend_ledger_refs before insert or update on public.spend_ledger
  for each row execute function public.check_browser_refs();

-- ---------- Row Level Security ----------
do $$ declare t text; begin
  foreach t in array array['browser_sessions','browser_steps'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- spend_ledger: users can read their spend; only the server writes it (the cap can't be edited client-side).
alter table public.spend_ledger enable row level security;
create policy "read own spend" on public.spend_ledger for select using (user_id = auth.uid());

-- session_vault: RLS on, no policies (service role only).
alter table public.session_vault enable row level security;

-- ---------- Realtime (live viewer state) ----------
alter publication supabase_realtime add table public.browser_sessions, public.browser_steps;
