-- 026_signal_ranking.sql
-- Additive signal ranking, strike windows, follow-up drafts, and calendar items.
-- Does not delete, truncate, or rewrite existing contacts, conversations,
-- contracts, call-target rows, or project scores.
--
-- Run in the Supabase SQL editor after 025_project_crm.sql.
-- Safe to re-run. Existing /api/targets stays unchanged.

-- ── Project ranking / strike-window columns ──────────────────
alter table public.projects add column if not exists ranking_reason text;
alter table public.projects add column if not exists ranking_updated_at timestamptz;
alter table public.projects add column if not exists signal_tier smallint;
alter table public.projects add column if not exists signal_fit_score smallint;
alter table public.projects add column if not exists signal_urgency_score smallint;
alter table public.projects add column if not exists signal_pain_score smallint;
alter table public.projects add column if not exists signal_likelihood_score smallint;
alter table public.projects add column if not exists manual_override boolean not null default false;
alter table public.projects add column if not exists manual_tier smallint;
alter table public.projects add column if not exists manual_fit_score smallint;
alter table public.projects add column if not exists manual_urgency_score smallint;
alter table public.projects add column if not exists manual_pain_score smallint;
alter table public.projects add column if not exists manual_likelihood_score smallint;
alter table public.projects add column if not exists manual_override_at timestamptz;
alter table public.projects add column if not exists manual_override_note text;
alter table public.projects add column if not exists outreach_start_date date;
alter table public.projects add column if not exists crew_arrival_date date;
alter table public.projects add column if not exists crew_travel text;
alter table public.projects add column if not exists trades_still_acquiring boolean not null default false;
alter table public.projects add column if not exists strike_zone_override text;

-- Allow a planning stage for the pre-strike zone. Existing stages stay valid.
alter table public.projects drop constraint if exists projects_stage_check;
alter table public.projects
  add constraint projects_stage_check
  check (stage in (
    'planning', 'tendering', 'pre_award', 'awarded', 'mobilizing',
    'trades_acquiring', 'under_construction'
  ));

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'projects_signal_tier_check') then
    alter table public.projects
      add constraint projects_signal_tier_check
      check (signal_tier is null or signal_tier between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_signal_fit_check') then
    alter table public.projects
      add constraint projects_signal_fit_check
      check (signal_fit_score is null or signal_fit_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_signal_urgency_check') then
    alter table public.projects
      add constraint projects_signal_urgency_check
      check (signal_urgency_score is null or signal_urgency_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_signal_pain_check') then
    alter table public.projects
      add constraint projects_signal_pain_check
      check (signal_pain_score is null or signal_pain_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_signal_likelihood_check') then
    alter table public.projects
      add constraint projects_signal_likelihood_check
      check (signal_likelihood_score is null or signal_likelihood_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_manual_tier_check') then
    alter table public.projects
      add constraint projects_manual_tier_check
      check (manual_tier is null or manual_tier between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_manual_fit_check') then
    alter table public.projects
      add constraint projects_manual_fit_check
      check (manual_fit_score is null or manual_fit_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_manual_urgency_check') then
    alter table public.projects
      add constraint projects_manual_urgency_check
      check (manual_urgency_score is null or manual_urgency_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_manual_pain_check') then
    alter table public.projects
      add constraint projects_manual_pain_check
      check (manual_pain_score is null or manual_pain_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_manual_likelihood_check') then
    alter table public.projects
      add constraint projects_manual_likelihood_check
      check (manual_likelihood_score is null or manual_likelihood_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_crew_travel_check') then
    alter table public.projects
      add constraint projects_crew_travel_check
      check (crew_travel is null or crew_travel in ('travelling', 'local', 'mixed', 'unknown'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_strike_zone_override_check') then
    alter table public.projects
      add constraint projects_strike_zone_override_check
      check (strike_zone_override is null or strike_zone_override in ('strike', 'pre_strike', 'later'));
  end if;
end $$;

create index if not exists idx_projects_outreach_start_date
  on public.projects (outreach_start_date)
  where outreach_start_date is not null;
create index if not exists idx_projects_crew_arrival_date
  on public.projects (crew_arrival_date)
  where crew_arrival_date is not null;
create index if not exists idx_projects_manual_override
  on public.projects (manual_override)
  where manual_override = true;

-- ── Activity signals against a project ───────────────────────
create table if not exists public.project_signals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  project_company_id uuid references public.project_companies (id) on delete set null,
  project_contact_id uuid references public.project_contacts (id) on delete set null,
  contact_id uuid references public.contacts (id) on delete set null,
  touchpoint_id uuid references public.touchpoints (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  signal_type text not null,
  reason text,
  source text,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'project_signals_type_check') then
    alter table public.project_signals
      add constraint project_signals_type_check
      check (signal_type in (
        'quote_requested',
        'waiting_on_info',
        'travelling_crew_confirmed',
        'trades_acquiring',
        'housing_need_confirmed',
        'meeting_held',
        'presentation_held',
        'not_interested'
      ));
  end if;
end $$;

create index if not exists idx_project_signals_project_id
  on public.project_signals (project_id, occurred_at desc);
create index if not exists idx_project_signals_company_id
  on public.project_signals (project_company_id)
  where project_company_id is not null;
create index if not exists idx_project_signals_project_contact_id
  on public.project_signals (project_contact_id)
  where project_contact_id is not null;
create index if not exists idx_project_signals_contact_id
  on public.project_signals (contact_id)
  where contact_id is not null;
create index if not exists idx_project_signals_touchpoint_id
  on public.project_signals (touchpoint_id)
  where touchpoint_id is not null;
create index if not exists idx_project_signals_conversation_id
  on public.project_signals (conversation_id)
  where conversation_id is not null;
create index if not exists idx_project_signals_type
  on public.project_signals (signal_type);

-- ── Follow-up email drafts (never sent by the app) ───────────
create table if not exists public.follow_up_drafts (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  project_contact_id uuid references public.project_contacts (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  touchpoint_id uuid references public.touchpoints (id) on delete set null,
  subject text not null,
  body text not null,
  status text not null default 'draft',
  warm boolean not null default false,
  offer_visit boolean not null default false,
  suggested_send_date date,
  next_follow_up_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'follow_up_drafts_status_check') then
    alter table public.follow_up_drafts
      add constraint follow_up_drafts_status_check
      check (status in ('draft', 'approved', 'dismissed'));
  end if;
end $$;

create unique index if not exists follow_up_drafts_conversation_key
  on public.follow_up_drafts (conversation_id)
  where conversation_id is not null;
create unique index if not exists follow_up_drafts_touchpoint_key
  on public.follow_up_drafts (touchpoint_id)
  where touchpoint_id is not null;
create index if not exists idx_follow_up_drafts_contact_id
  on public.follow_up_drafts (contact_id);
create index if not exists idx_follow_up_drafts_project_id
  on public.follow_up_drafts (project_id)
  where project_id is not null;
create index if not exists idx_follow_up_drafts_project_contact_id
  on public.follow_up_drafts (project_contact_id)
  where project_contact_id is not null;
create index if not exists idx_follow_up_drafts_send_date
  on public.follow_up_drafts (suggested_send_date)
  where suggested_send_date is not null;
create index if not exists idx_follow_up_drafts_next_date
  on public.follow_up_drafts (next_follow_up_date)
  where next_follow_up_date is not null;
create index if not exists idx_follow_up_drafts_status
  on public.follow_up_drafts (status);

-- ── Calendar items for meetings / presentations ──────────────
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete set null,
  project_contact_id uuid references public.project_contacts (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  event_type text not null,
  title text not null,
  event_date date not null,
  priority boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'calendar_events_type_check') then
    alter table public.calendar_events
      add constraint calendar_events_type_check
      check (event_type in ('meeting', 'presentation', 'lunch_and_learn', 'visit', 'other'));
  end if;
end $$;

create index if not exists idx_calendar_events_project_id
  on public.calendar_events (project_id)
  where project_id is not null;
create index if not exists idx_calendar_events_contact_id
  on public.calendar_events (contact_id)
  where contact_id is not null;
create index if not exists idx_calendar_events_project_contact_id
  on public.calendar_events (project_contact_id)
  where project_contact_id is not null;
create index if not exists idx_calendar_events_conversation_id
  on public.calendar_events (conversation_id)
  where conversation_id is not null;
create index if not exists idx_calendar_events_date
  on public.calendar_events (event_date);

do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_updated_at'
  ) then
    if not exists (select 1 from pg_trigger where tgname = 'follow_up_drafts_updated_at') then
      create trigger follow_up_drafts_updated_at
        before update on public.follow_up_drafts
        for each row execute function public.update_updated_at();
    end if;
    if not exists (select 1 from pg_trigger where tgname = 'calendar_events_updated_at') then
      create trigger calendar_events_updated_at
        before update on public.calendar_events
        for each row execute function public.update_updated_at();
    end if;
  end if;
end $$;

alter table public.project_signals enable row level security;
alter table public.follow_up_drafts enable row level security;
alter table public.calendar_events enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'project_signals' and policyname = 'project_signals_service_role_all'
  ) then
    create policy project_signals_service_role_all
      on public.project_signals for all to service_role using (true) with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'follow_up_drafts' and policyname = 'follow_up_drafts_service_role_all'
  ) then
    create policy follow_up_drafts_service_role_all
      on public.follow_up_drafts for all to service_role using (true) with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'calendar_events' and policyname = 'calendar_events_service_role_all'
  ) then
    create policy calendar_events_service_role_all
      on public.calendar_events for all to service_role using (true) with check (true);
  end if;
end $$;

grant select, insert, update, delete on public.project_signals to service_role;
grant select, insert, update, delete on public.follow_up_drafts to service_role;
grant select, insert, update, delete on public.calendar_events to service_role;
