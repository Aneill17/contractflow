-- 024_calls.sql
-- Additive. Does not delete or rewrite existing contacts, conversations, or tasks.
-- Creates the private call-recordings bucket, call columns, and the editable sales script.

alter table public.conversations
  add column if not exists outcome text,
  add column if not exists duration_sec integer,
  add column if not exists recording_path text,
  add column if not exists transcript text,
  add column if not exists analysis jsonb,
  add column if not exists processing_status text,
  add column if not exists processing_error text,
  add column if not exists script_checks jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'conversations_outcome_check') then
    alter table public.conversations
      add constraint conversations_outcome_check
      check (outcome is null or outcome in (
        'no_answer', 'voicemail', 'connected', 'meeting_booked',
        'not_interested', 'wrong_contact', 'follow_up', 'quote_requested'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'conversations_duration_sec_check') then
    alter table public.conversations
      add constraint conversations_duration_sec_check
      check (duration_sec is null or duration_sec >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'conversations_processing_status_check') then
    alter table public.conversations
      add constraint conversations_processing_status_check
      check (processing_status is null or processing_status in (
        'pending', 'transcribing', 'analyzing', 'done', 'error'
      ));
  end if;
end $$;

create index if not exists idx_conversations_outcome
  on public.conversations (outcome)
  where outcome is not null;

create index if not exists idx_conversations_processing
  on public.conversations (processing_status)
  where processing_status is not null and processing_status <> 'done';

-- Editable call script. The call screen reads the active row.
create table if not exists public.sales_scripts (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Default',
  is_active boolean not null default true,
  content jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.sales_scripts enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'sales_scripts' and policyname = 'sales_scripts_service_role_all'
  ) then
    create policy sales_scripts_service_role_all
      on public.sales_scripts
      for all
      to service_role
      using (true)
      with check (true);
  end if;
end $$;

grant select, insert, update, delete on public.sales_scripts to service_role;

insert into public.sales_scripts (name, is_active, content)
select 'Default', true, $script$
{
  "positioning": "Elias Range Stays is one point of contact for crew housing, so the project manager and the team spend less time managing housing and stay focused on the build. Do not lead with cost savings. Cost is often a pass-through.",
  "proof": "Maxwell Floors' crew on the Cowichan District Hospital project.",
  "discovery": [
    {"id": "crew_size", "label": "Crew size and labour curve", "detail": "How many people, and how does that ramp?"},
    {"id": "dates", "label": "Start date and duration", "detail": "When do they mobilize, and for how long?"},
    {"id": "current_housing", "label": "Where crews stay now and who books it", "detail": "Hotels, rentals, or per diem — and who is stuck booking it?"},
    {"id": "pain", "label": "Pain points", "detail": "Time spent, last-minute changes, and quality of the rooms."},
    {"id": "decision", "label": "Who decides and who pays", "detail": "GC versus the trade. Per diem versus housing provided."},
    {"id": "other_trades", "label": "Other trades who need housing", "detail": "Who else on this project is still scrambling for rooms?"}
  ],
  "objections": [
    {"id": "cleaning", "label": "Cleaning / damage", "response": "We deal with turnover and damage with the landlord, so supers are not chasing units. One contact, not a group text."},
    {"id": "headcount", "label": "Headcount volatility", "response": "Crew counts move. We plan around the labour curve and adjust rooms as the job ramps, instead of you rebooking every week."},
    {"id": "payment", "label": "Payment terms", "response": "Housing is often a pass-through. We line billing up with how the job already pays for rooms, whether that is the GC or the trade."},
    {"id": "union", "label": "Union staff", "response": "We house the crew you are already bringing. We are the lodging desk, not a labour broker."}
  ],
  "close": [
    {"id": "book_meeting", "label": "Book a discovery call or meeting"},
    {"id": "case_study", "label": "Send the case study"},
    {"id": "intros", "label": "Get intros to other trades"}
  ]
}
$script$::jsonb
where not exists (select 1 from public.sales_scripts where is_active = true);

-- Private bucket. Service role uploads; playback uses a signed URL.
insert into storage.buckets (id, name, public)
values ('call-recordings', 'call-recordings', false)
on conflict (id) do update set public = false;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit'
  ) then
    update storage.buckets set file_size_limit = 26214400 where id = 'call-recordings';
  end if;
end $$;
