-- 027_linkedin_outreach.sql
-- Additive LinkedIn follow-up drafts and daily outreach activity tracking.
-- Does not delete, truncate, or rewrite existing contacts, conversations,
-- call records, quotes, contracts, or project scores.
--
-- Run in the Supabase SQL editor after 026_signal_ranking.sql.
-- Safe to re-run. Existing /api/targets stays unchanged.
-- This file does not depend on 026 tables, so Calendar and follow-up drafts
-- keep the same 026 migration hint when that file has not been applied yet.

create table if not exists public.outreach_activities (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  project_id uuid references public.projects (id) on delete set null,
  project_contact_id uuid references public.project_contacts (id) on delete set null,
  follow_up_draft_id uuid,
  activity_date date not null,
  call_outcome text,
  call_took_place boolean not null default false,
  email_address text,
  email_draft_subject text,
  email_draft_body text,
  email_sent boolean not null default false,
  email_sent_at timestamptz,
  linkedin_url text,
  linkedin_draft_body text,
  linkedin_connected boolean not null default false,
  linkedin_connected_at timestamptz,
  linkedin_message_sent boolean not null default false,
  linkedin_message_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'outreach_activities_outcome_check') then
    alter table public.outreach_activities
      add constraint outreach_activities_outcome_check
      check (call_outcome is null or call_outcome in (
        'no_answer', 'voicemail', 'connected', 'meeting_booked',
        'not_interested', 'wrong_contact', 'follow_up', 'quote_requested'
      ));
  end if;
end $$;

create unique index if not exists outreach_activities_contact_day_key
  on public.outreach_activities (contact_id, activity_date);
create index if not exists idx_outreach_activities_activity_date
  on public.outreach_activities (activity_date);
create index if not exists idx_outreach_activities_conversation_id
  on public.outreach_activities (conversation_id)
  where conversation_id is not null;
create index if not exists idx_outreach_activities_project_id
  on public.outreach_activities (project_id)
  where project_id is not null;
create index if not exists idx_outreach_activities_project_contact_id
  on public.outreach_activities (project_contact_id)
  where project_contact_id is not null;
create index if not exists idx_outreach_activities_follow_up_draft_id
  on public.outreach_activities (follow_up_draft_id)
  where follow_up_draft_id is not null;

do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_updated_at'
  ) then
    if not exists (select 1 from pg_trigger where tgname = 'outreach_activities_updated_at') then
      create trigger outreach_activities_updated_at
        before update on public.outreach_activities
        for each row execute function public.update_updated_at();
    end if;
  end if;
end $$;

alter table public.outreach_activities enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'outreach_activities' and policyname = 'outreach_activities_service_role_all'
  ) then
    create policy outreach_activities_service_role_all
      on public.outreach_activities for all to service_role using (true) with check (true);
  end if;
end $$;

grant select, insert, update, delete on public.outreach_activities to service_role;
