-- 023_sales_targets_and_tasks.sql
-- Additive only. Does not delete, truncate, or rewrite existing contact,
-- conversation, contract, or unit rows.
--
-- Run in the Supabase SQL editor after creating Austin's Auth user:
--   Authentication → Users → Add user → austin@eliasrangestays.ca
-- Re-run this file after that user exists so the owner profile upsert matches.

-- ── Sales fields on contacts ─────────────────────────────────
-- Kept on contacts (not a separate targets table) because the call list,
-- bulk upsert, and ingest all identify a person by email or name + company.

alter table public.contacts
  add column if not exists linkedin_url text,
  add column if not exists project_name text,
  add column if not exists project_location text,
  add column if not exists province text,
  add column if not exists project_status text,
  add column if not exists project_est_start date,
  add column if not exists priority smallint,
  add column if not exists call_date date,
  add column if not exists suggested_opener text,
  add column if not exists voicemail_script text,
  add column if not exists outcome text,
  add column if not exists next_step text,
  add column if not exists next_step_date date,
  add column if not exists linkedin_status text,
  add column if not exists source_url text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contacts_province_check') then
    alter table public.contacts
      add constraint contacts_province_check
      check (province is null or province in ('BC', 'AB'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'contacts_project_status_check') then
    alter table public.contacts
      add constraint contacts_project_status_check
      check (project_status is null or project_status in (
        'tendering', 'awarded', 'preconstruction', 'underway', 'pipeline'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'contacts_priority_check') then
    alter table public.contacts
      add constraint contacts_priority_check
      check (priority is null or priority between 1 and 4);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'contacts_outcome_check') then
    alter table public.contacts
      add constraint contacts_outcome_check
      check (outcome is null or outcome in (
        'no_answer', 'voicemail', 'connected', 'meeting_booked',
        'not_interested', 'wrong_contact', 'follow_up', 'quote_requested'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'contacts_linkedin_status_check') then
    alter table public.contacts
      add constraint contacts_linkedin_status_check
      check (linkedin_status is null or linkedin_status in (
        'not_connected', 'requested', 'connected', 'messaged', 'replied'
      ));
  end if;
end $$;

-- Today view filters on call_date and sorts by priority. Partial indexes
-- skip contacts that are not on a call list or follow-up.
create index if not exists idx_contacts_call_date_priority
  on public.contacts (call_date, priority)
  where call_date is not null;

create index if not exists idx_contacts_next_step_date
  on public.contacts (next_step_date)
  where next_step_date is not null;

create index if not exists idx_contacts_email_lower
  on public.contacts (lower(email))
  where email is not null;

create index if not exists idx_contacts_linkedin_url
  on public.contacts (linkedin_url)
  where linkedin_url is not null;

-- ── Conversations: LinkedIn type + ingest dedupe ─────────────
alter table public.conversations
  add column if not exists source text,
  add column if not exists external_id text;

alter table public.conversations drop constraint if exists conversations_type_check;
alter table public.conversations
  add constraint conversations_type_check
  check (type in (
    'call', 'text', 'email', 'meeting', 'in_person', 'voicemail', 'other', 'linkedin'
  ));

-- NULLs stay allowed so older rows and manual logs do not collide.
create unique index if not exists conversations_source_external_id_key
  on public.conversations (source, external_id)
  where source is not null
    and external_id is not null
    and btrim(source) <> ''
    and btrim(external_id) <> '';

-- ── Close the public Data API on CRM tables ──────────────────
-- The previous policies were FOR ALL with USING (true) and no TO clause,
-- so the anon key could read every contact. The app reads these tables
-- with the service role after a staff session check. Service role bypasses
-- RLS; these policies document that and keep anon/authenticated out.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'contacts' and policyname = 'contacts_service_role_all'
  ) then
    create policy contacts_service_role_all
      on public.contacts
      for all
      to service_role
      using (true)
      with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'conversations' and policyname = 'conversations_service_role_all'
  ) then
    create policy conversations_service_role_all
      on public.conversations
      for all
      to service_role
      using (true)
      with check (true);
  end if;
end $$;

drop policy if exists "Service role full access - contacts" on public.contacts;
drop policy if exists "Service role full access - conversations" on public.conversations;

-- ── Tasks (GET /api/tasks currently 500s: table is not in the schema) ──
-- staff is created first because tasks.assigned_to references it.
-- Both were defined in 006_team_contractors.sql and are missing in production.

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text default 'ground_team',
  email text,
  phone text,
  status text default 'active',
  notes text,
  created_at timestamptz default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  assigned_to uuid references public.staff (id) on delete set null,
  contract_id uuid references public.contracts (id) on delete set null,
  unit_id uuid references public.units (id) on delete set null,
  priority text default 'normal',
  status text default 'open',
  due_date date,
  completed_at timestamptz,
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_tasks_assigned_to on public.tasks (assigned_to);
create index if not exists idx_tasks_due_date on public.tasks (due_date);
create index if not exists idx_tasks_status on public.tasks (status);
create index if not exists idx_tasks_contract_id on public.tasks (contract_id);
create index if not exists idx_tasks_unit_id on public.tasks (unit_id);

alter table public.staff enable row level security;
alter table public.tasks enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'staff' and policyname = 'staff_service_role_all'
  ) then
    create policy staff_service_role_all
      on public.staff
      for all
      to service_role
      using (true)
      with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'tasks' and policyname = 'tasks_service_role_all'
  ) then
    create policy tasks_service_role_all
      on public.tasks
      for all
      to service_role
      using (true)
      with check (true);
  end if;
end $$;

grant select, insert, update, delete on public.staff to service_role;
grant select, insert, update, delete on public.tasks to service_role;

-- ── Austin's owner profile, once the Auth user exists ────────
insert into public.user_profiles (id, role, name, email)
select u.id, 'owner', 'Austin Neill', u.email
from auth.users u
where lower(u.email) = 'austin@eliasrangestays.ca'
on conflict (id) do update
  set role = 'owner',
      name = coalesce(public.user_profiles.name, excluded.name),
      email = excluded.email;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'user_profiles'
      and column_name = 'role_type'
  ) then
    update public.user_profiles
      set role_type = 'internal'
      where lower(email) = 'austin@eliasrangestays.ca'
        and role_type is distinct from 'internal';
  end if;
end $$;
