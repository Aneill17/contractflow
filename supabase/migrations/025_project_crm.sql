-- 025_project_crm.sql
-- Additive project-first outbound CRM. Does not delete, truncate, or rewrite
-- existing contacts, conversations, contracts, or call-target rows.
--
-- Run in the Supabase SQL editor after 023 and 024.
-- Existing /api/targets and /api/targets/bulk keep reading contacts unchanged.

-- ── Projects ─────────────────────────────────────────────────
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  external_id text,
  name text not null,
  province text,
  city_region text,
  sector text,
  est_value text,
  stage text not null default 'tendering',
  start_completion_window text,
  owner_proponent text,
  primary_gcs text,
  known_subtrades text,
  housing_need text,
  why_crews_needed text,
  source_url text,
  tier smallint not null default 3,
  fit_score smallint not null default 3,
  urgency_score smallint not null default 3,
  pain_score smallint not null default 3,
  likelihood_score smallint not null default 3,
  total_score smallint generated always as (
    fit_score + urgency_score + pain_score + likelihood_score
  ) stored,
  notes text,
  latest_update text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'projects_province_check') then
    alter table public.projects
      add constraint projects_province_check
      check (province is null or province in ('BC', 'AB'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_stage_check') then
    alter table public.projects
      add constraint projects_stage_check
      check (stage in (
        'tendering', 'pre_award', 'awarded', 'mobilizing',
        'trades_acquiring', 'under_construction'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_housing_need_check') then
    alter table public.projects
      add constraint projects_housing_need_check
      check (housing_need is null or housing_need in ('High', 'Medium'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_tier_check') then
    alter table public.projects
      add constraint projects_tier_check
      check (tier between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_fit_score_check') then
    alter table public.projects
      add constraint projects_fit_score_check check (fit_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_urgency_score_check') then
    alter table public.projects
      add constraint projects_urgency_score_check check (urgency_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_pain_score_check') then
    alter table public.projects
      add constraint projects_pain_score_check check (pain_score between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_likelihood_score_check') then
    alter table public.projects
      add constraint projects_likelihood_score_check check (likelihood_score between 1 and 5);
  end if;
end $$;

create unique index if not exists projects_external_id_key
  on public.projects (external_id)
  where external_id is not null and btrim(external_id) <> '';

create index if not exists idx_projects_province on public.projects (province);
create index if not exists idx_projects_stage on public.projects (stage);
create index if not exists idx_projects_sector on public.projects (sector);
create index if not exists idx_projects_housing_need on public.projects (housing_need);
create index if not exists idx_projects_tier on public.projects (tier);
create index if not exists idx_projects_total_score on public.projects (total_score desc);

-- ── Companies on a project, by side ──────────────────────────
create table if not exists public.project_companies (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  side text not null,
  lunch_and_learn_status text not null default 'not_asked',
  presentation_status text not null default 'not_started',
  quote_status text not null default 'none',
  contract_status text not null default 'none',
  quote_contract_id uuid references public.contracts (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'project_companies_side_check') then
    alter table public.project_companies
      add constraint project_companies_side_check
      check (side in ('owner', 'gc', 'sub_trade'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_companies_ll_check') then
    alter table public.project_companies
      add constraint project_companies_ll_check
      check (lunch_and_learn_status in ('not_asked', 'requested', 'booked', 'done'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_companies_presentation_check') then
    alter table public.project_companies
      add constraint project_companies_presentation_check
      check (presentation_status in ('not_started', 'scheduled', 'done'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_companies_quote_check') then
    alter table public.project_companies
      add constraint project_companies_quote_check
      check (quote_status in ('none', 'requested', 'sent'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_companies_contract_check') then
    alter table public.project_companies
      add constraint project_companies_contract_check
      check (contract_status in ('none', 'active'));
  end if;
end $$;

create unique index if not exists project_companies_project_side_name_key
  on public.project_companies (project_id, side, lower(name));

create index if not exists idx_project_companies_project_id
  on public.project_companies (project_id);
create index if not exists idx_project_companies_quote_contract_id
  on public.project_companies (quote_contract_id)
  where quote_contract_id is not null;

-- ── People on a project (links to existing contacts / targets) ─
create table if not exists public.project_contacts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  project_company_id uuid not null references public.project_companies (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  relevance text not null default 'medium',
  follow_up_status text not null default 'never_spoken_to',
  pipeline_bucket text not null default 'new_leads',
  called_count integer not null default 0,
  last_called_at timestamptz,
  emailed boolean not null default false,
  last_emailed_at timestamptz,
  linkedin_connected boolean not null default false,
  coffee_1on1 boolean not null default false,
  lunch_and_learn_asked boolean not null default false,
  warm_path_note text,
  referred_by_contact_id uuid references public.contacts (id) on delete set null,
  referral_discount_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'project_contacts_relevance_check') then
    alter table public.project_contacts
      add constraint project_contacts_relevance_check
      check (relevance in ('highly_relevant', 'medium', 'not_relevant'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_contacts_follow_up_check') then
    alter table public.project_contacts
      add constraint project_contacts_follow_up_check
      check (follow_up_status in (
        'never_spoken_to', 'needs_follow_up', 'warm_active',
        'referred', 'quarterly_check_in', 'nurture'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_contacts_bucket_check') then
    alter table public.project_contacts
      add constraint project_contacts_bucket_check
      check (pipeline_bucket in (
        'new_leads', 'internal_referrals', 'quarterly_check_ins', 'nurture_drip'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_contacts_called_count_check') then
    alter table public.project_contacts
      add constraint project_contacts_called_count_check
      check (called_count >= 0);
  end if;
end $$;

create unique index if not exists project_contacts_project_contact_key
  on public.project_contacts (project_id, contact_id);

create index if not exists idx_project_contacts_project_id
  on public.project_contacts (project_id);
create index if not exists idx_project_contacts_company_id
  on public.project_contacts (project_company_id);
create index if not exists idx_project_contacts_contact_id
  on public.project_contacts (contact_id);
create index if not exists idx_project_contacts_follow_up
  on public.project_contacts (follow_up_status);
create index if not exists idx_project_contacts_bucket
  on public.project_contacts (pipeline_bucket);
create index if not exists idx_project_contacts_relevance
  on public.project_contacts (relevance);
create index if not exists idx_project_contacts_referred_by
  on public.project_contacts (referred_by_contact_id)
  where referred_by_contact_id is not null;

-- ── Touchpoints ready for email / phone / LinkedIn / meeting sync ─
create table if not exists public.touchpoints (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references public.contacts (id) on delete set null,
  project_id uuid references public.projects (id) on delete set null,
  project_contact_id uuid references public.project_contacts (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  channel text not null,
  direction text,
  subject text,
  body_summary text,
  full_content text,
  occurred_at timestamptz not null default now(),
  extracted_next_step text,
  duration_sec integer,
  outcome text,
  recording_url text,
  phone_link text,
  notes text,
  source text,
  external_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'touchpoints_channel_check') then
    alter table public.touchpoints
      add constraint touchpoints_channel_check
      check (channel in (
        'email', 'phone', 'text', 'linkedin', 'meeting',
        'coffee', 'lunch_and_learn', 'other'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'touchpoints_direction_check') then
    alter table public.touchpoints
      add constraint touchpoints_direction_check
      check (direction is null or direction in ('outbound', 'inbound'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'touchpoints_duration_check') then
    alter table public.touchpoints
      add constraint touchpoints_duration_check
      check (duration_sec is null or duration_sec >= 0);
  end if;
end $$;

create unique index if not exists touchpoints_source_external_id_key
  on public.touchpoints (source, external_id)
  where source is not null
    and external_id is not null
    and btrim(source) <> ''
    and btrim(external_id) <> '';

create index if not exists idx_touchpoints_contact_id on public.touchpoints (contact_id);
create index if not exists idx_touchpoints_project_id on public.touchpoints (project_id);
create index if not exists idx_touchpoints_project_contact_id on public.touchpoints (project_contact_id);
create index if not exists idx_touchpoints_occurred_at on public.touchpoints (occurred_at desc);
create index if not exists idx_touchpoints_channel on public.touchpoints (channel);

-- Keep updated_at current when the shared trigger function exists.
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_updated_at'
  ) then
    if not exists (select 1 from pg_trigger where tgname = 'projects_updated_at') then
      create trigger projects_updated_at
        before update on public.projects
        for each row execute function public.update_updated_at();
    end if;
    if not exists (select 1 from pg_trigger where tgname = 'project_companies_updated_at') then
      create trigger project_companies_updated_at
        before update on public.project_companies
        for each row execute function public.update_updated_at();
    end if;
    if not exists (select 1 from pg_trigger where tgname = 'project_contacts_updated_at') then
      create trigger project_contacts_updated_at
        before update on public.project_contacts
        for each row execute function public.update_updated_at();
    end if;
  end if;
end $$;

alter table public.projects enable row level security;
alter table public.project_companies enable row level security;
alter table public.project_contacts enable row level security;
alter table public.touchpoints enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'projects' and policyname = 'projects_service_role_all'
  ) then
    create policy projects_service_role_all
      on public.projects for all to service_role using (true) with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'project_companies' and policyname = 'project_companies_service_role_all'
  ) then
    create policy project_companies_service_role_all
      on public.project_companies for all to service_role using (true) with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'project_contacts' and policyname = 'project_contacts_service_role_all'
  ) then
    create policy project_contacts_service_role_all
      on public.project_contacts for all to service_role using (true) with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'touchpoints' and policyname = 'touchpoints_service_role_all'
  ) then
    create policy touchpoints_service_role_all
      on public.touchpoints for all to service_role using (true) with check (true);
  end if;
end $$;

grant select, insert, update, delete on public.projects to service_role;
grant select, insert, update, delete on public.project_companies to service_role;
grant select, insert, update, delete on public.project_contacts to service_role;
grant select, insert, update, delete on public.touchpoints to service_role;
