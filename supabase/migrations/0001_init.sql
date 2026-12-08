-- Digital Gogo: initial schema
-- Every user-owned table carries user_id and is protected by Row Level Security,
-- so one user can never read or change another user's data.

create extension if not exists "pgcrypto";

-- ---------- helpers ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ---------- profiles (identity) ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- user_preferences ----------
create table public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferred_name text not null default '',
  tone text not null default 'warm' check (tone in ('warm','concise','formal')),
  language text not null default 'English',
  country text not null default 'Zimbabwe',
  city text not null default '',
  timezone text not null default 'Africa/Harare',
  currency text not null default 'USD' check (currency in ('USD','ZAR','ZiG','BWP','KES','NGN','GHS','GBP','EUR','AED')),
  date_format text not null default 'day-first' check (date_format in ('day-first','month-first')),
  theme text not null default 'system' check (theme in ('light','dark','system')),
  notify_in_app boolean not null default true,
  notify_email boolean not null default false,
  notify_reminders boolean not null default true,
  notify_approvals boolean not null default true,
  notify_scheduled boolean not null default true,
  panels jsonb not null default '["today","priority","followups","bills","travel","reminders"]',
  panel_options jsonb not null default '{}',
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- memories ----------
create table public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  source text not null default 'confirmed' check (source in ('confirmed','inferred')),
  created_at timestamptz not null default now()
);

-- ---------- projects ----------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  purpose text not null default '',
  next_step text not null default '',
  status text not null default 'active' check (status in ('active','on hold','done')),
  archived boolean not null default false,
  decisions jsonb not null default '[]',
  milestones jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  size_bytes bigint not null default 0,
  mime_type text not null default 'application/octet-stream',
  storage_path text not null,
  extracted_text text,
  created_at timestamptz not null default now()
);

-- ---------- conversations & messages ----------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null default '',
  attachments jsonb not null default '[]',
  meta jsonb not null default '{}',   -- refs, browser sessions, run summary, error, note
  created_at timestamptz not null default now()
);

-- ---------- agent runs ----------
create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  title text not null default '',
  status text not null default 'running' check (status in ('running','completed','waiting','failed','stopped')),
  provider text,
  model text,
  trigger text not null default 'chat' check (trigger in ('chat','automation')),
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.agent_run_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references public.agent_runs(id) on delete cascade,
  position int not null,
  label text not null,
  status text not null check (status in ('pending','in_progress','completed','waiting','blocked','failed')),
  detail text,
  tool text,
  input jsonb,
  output jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- tasks ----------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '',
  due_at timestamptz,
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  category text not null default 'General',
  recurrence text not null default 'none' check (recurrence in ('none','daily','weekdays','weekly','monthly','custom')),
  recurrence_interval int not null default 1 check (recurrence_interval between 1 and 365),
  recurrence_unit text not null default 'day' check (recurrence_unit in ('day','week','month')),
  remind_before_minutes int check (remind_before_minutes between 0 and 43200),
  reminded_at timestamptz,
  status text not null default 'open' check (status in ('open','done')),
  completed_at timestamptz,
  last_done_at timestamptz,
  source text not null default 'You',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_due_idx on public.tasks (user_id, status, due_at);

-- ---------- automations (reusable workflows) ----------
create table public.automations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  name text not null,
  description text not null default '',
  instructions text not null,
  required_inputs jsonb not null default '[]',
  trigger text not null default 'schedule' check (trigger in ('schedule','manual')),
  frequency text not null default 'weekly' check (frequency in ('daily','weekly','monthly')),
  day_of_week int not null default 1 check (day_of_week between 0 and 6),
  day_of_month int not null default 1 check (day_of_month between 1 and 28),
  time_of_day text not null default '08:00',
  permission text not null default 'ask_first' check (permission in ('draft_only','ask_first')),
  active boolean not null default false,
  confirmed boolean not null default false,
  next_run_at timestamptz,
  last_run_at timestamptz,
  due_noted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- approvals ----------
create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  type text not null check (type in ('email','message','booking','purchase','payment','form','publish','cancel','other')),
  title text not null,
  recipient text not null default '',
  subject text not null default '',
  body text not null default '',
  amount numeric,
  currency text,
  details jsonb not null default '[]',
  consequence text not null default '',
  via text,
  state text not null default 'awaiting' check (state in ('awaiting','approved','rejected')),
  result text check (result in ('not_sent','for_you','submitted','confirmed','failed')),
  result_detail text,
  external_id text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- activity log ----------
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  status text not null check (status in ('suggested','drafted','awaiting_approval','approved','rejected','in_progress','submitted','confirmed','completed','scheduled','blocked','failed')),
  category text not null default 'General',
  outcome text not null default '',
  conversation_id uuid references public.conversations(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  approval_id uuid references public.approvals(id) on delete set null,
  created_at timestamptz not null default now()
);
create index activity_user_idx on public.activity_logs (user_id, created_at desc);

-- ---------- notifications ----------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  link text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- connected services ----------
-- Visible to the user: which services are connected. Tokens live in service_tokens (server only).
create table public.connected_services (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  service text not null,
  provider text not null,
  account_email text,
  scopes text[] not null default '{}',
  status text not null default 'connected' check (status in ('connected','error')),
  last_error text,
  connected_at timestamptz not null default now(),
  unique (user_id, service)
);

create table public.service_tokens (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  access_token_enc text not null,
  refresh_token_enc text,
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

create table public.oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  services text[] not null,
  return_to text not null default '/settings',
  created_at timestamptz not null default now()
);

-- ---------- updated_at triggers ----------
do $$ declare t text; begin
  foreach t in array array['profiles','user_preferences','projects','conversations','agent_run_steps','tasks','automations','approvals'] loop
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- ---------- new user bootstrap ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''));
  insert into public.user_preferences (user_id, preferred_name)
    values (new.id, split_part(coalesce(new.raw_user_meta_data->>'full_name', ''), ' ', 1));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
create policy "own profile" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());

do $$ declare t text; begin
  foreach t in array array['user_preferences','memories','projects','project_files','conversations','messages','agent_runs','agent_run_steps','tasks','automations','approvals','activity_logs','notifications'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- connected_services: users can see and remove their connections; only the server (service role) creates them.
alter table public.connected_services enable row level security;
create policy "read own connections" on public.connected_services for select using (user_id = auth.uid());
create policy "delete own connections" on public.connected_services for delete using (user_id = auth.uid());

-- Tokens and OAuth state: RLS on with no policies, so only the service role can touch them.
alter table public.service_tokens enable row level security;
alter table public.oauth_states enable row level security;

-- A conversation, task or file may only point at the caller's own project / conversation.
create or replace function public.check_owned_refs() returns trigger language plpgsql as $$
begin
  if tg_table_name in ('conversations','tasks','project_files','approvals') and new.project_id is not null
     and not exists (select 1 from public.projects p where p.id = new.project_id and p.user_id = new.user_id) then
    raise exception 'project does not belong to user';
  end if;
  if tg_table_name in ('messages') and not exists (select 1 from public.conversations c where c.id = new.conversation_id and c.user_id = new.user_id) then
    raise exception 'conversation does not belong to user';
  end if;
  return new;
end $$;
create trigger conversations_refs before insert or update on public.conversations for each row execute function public.check_owned_refs();
create trigger tasks_refs before insert or update on public.tasks for each row execute function public.check_owned_refs();
create trigger files_refs before insert or update on public.project_files for each row execute function public.check_owned_refs();
create trigger approvals_refs before insert or update on public.approvals for each row execute function public.check_owned_refs();
create trigger messages_refs before insert or update on public.messages for each row execute function public.check_owned_refs();

-- ---------- Storage ----------
insert into storage.buckets (id, name, public, file_size_limit) values
  ('project-files', 'project-files', false, 20971520),
  ('avatars', 'avatars', true, 5242880)
on conflict (id) do nothing;

create policy "own project files read" on storage.objects for select
  using (bucket_id = 'project-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own project files write" on storage.objects for insert
  with check (bucket_id = 'project-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own project files delete" on storage.objects for delete
  using (bucket_id = 'project-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own avatar write" on storage.objects for insert
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own avatar update" on storage.objects for update
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own avatar delete" on storage.objects for delete
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Realtime ----------
alter publication supabase_realtime add table
  public.tasks, public.approvals, public.notifications, public.activity_logs, public.automations,
  public.projects, public.conversations, public.messages, public.connected_services, public.memories, public.user_preferences;
