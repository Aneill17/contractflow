-- ============================================================
-- ContractFlow — Supabase Schema
-- Paste this entire file into Supabase → SQL Editor → Run
-- ============================================================

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- ── Contracts ────────────────────────────────────────────────
create table contracts (
  id              uuid primary key default uuid_generate_v4(),
  reference       text unique not null,
  client_name     text not null,
  contact_name    text not null,
  contact_email   text not null,
  location        text not null,
  units           integer not null default 1,
  price_per_unit  integer not null,
  start_date      date not null,
  end_date        date not null,
  payment_due     date,
  payment_method  text default 'EFT',
  notes           text default '',
  stage           integer not null default 0,
  client_token    text unique not null default encode(gen_random_bytes(32), 'hex'),
  client_sig      text,
  provider_sig    text,
  contract_file_url text,
  hotel_comparable_rate integer default 0,
  quote_schedule  jsonb,
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

-- ── Occupants ────────────────────────────────────────────────
create table occupants (
  id              uuid primary key default uuid_generate_v4(),
  contract_id     uuid references contracts(id) on delete cascade,
  name            text not null,
  created_at      timestamptz default now()
);

-- ── Audit Logs ───────────────────────────────────────────────
create table audit_logs (
  id              uuid primary key default uuid_generate_v4(),
  contract_id     uuid references contracts(id) on delete cascade,
  actor           text not null,
  action          text not null,
  created_at      timestamptz default now()
);

-- ── Auto-update updated_at ───────────────────────────────────
create or replace function update_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger contracts_updated_at
  before update on contracts
  for each row execute function update_updated_at();

-- ── Row Level Security ───────────────────────────────────────
alter table contracts    enable row level security;
alter table occupants    enable row level security;
alter table audit_logs   enable row level security;

-- Internal team: full access (service role key used in API routes)
create policy "Service role full access - contracts"
  on contracts for all using (true);

create policy "Service role full access - occupants"
  on occupants for all using (true);

create policy "Service role full access - audit_logs"
  on audit_logs for all using (true);

-- ── Indexes ──────────────────────────────────────────────────
create index idx_contracts_stage        on contracts(stage);
create index idx_contracts_client_token on contracts(client_token);
create index idx_occupants_contract     on occupants(contract_id);
create index idx_audit_contract         on audit_logs(contract_id);

-- ── Sample Data ──────────────────────────────────────────────
insert into contracts (reference, client_name, contact_name, contact_email, location, units, price_per_unit, start_date, end_date, payment_due, payment_method, notes, stage, client_sig)
values (
  'QT-2024-0089',
  'Meridian Construction Group',
  'Sandra Leigh',
  's.leigh@meridiancg.com',
  'Whistler, BC — Alpine Lodges',
  3, 3200,
  '2025-05-01', '2025-07-31',
  '2025-04-15', 'EFT',
  'Ground floor units preferred. Parking for 2 vehicles.',
  4,
  'Sandra Leigh'
);

insert into occupants (contract_id, name)
select id, unnest(array['James Holt', 'Marcus Reyes', 'Priya Anand'])
from contracts where reference = 'QT-2024-0089';

insert into audit_logs (contract_id, actor, action)
select id, unnest(array['System', 'Alex T.', 'Sandra Leigh', 'System', 'Sandra Leigh']),
       unnest(array['Request received', 'Quote generated and sent', 'Quote approved', 'Confirmation package sent', 'Contract signed by client'])
from contracts where reference = 'QT-2024-0089';

-- ── Contacts (CRM) ───────────────────────────────────────────
create table if not exists contacts (
  id            uuid primary key default uuid_generate_v4(),
  name          text not null,
  company       text,
  role          text,
  email         text,
  phone         text,
  source        text not null default 'direct'
                  check (source in ('direct', 'referral', 'event', 'cold')),
  referred_by   text,
  contract_id   uuid references contracts(id) on delete set null,
  quoted        boolean not null default false,
  status        text not null default 'prospect'
                  check (status in ('prospect', 'quoted', 'active', 'inactive')),
  notes         text,
  linkedin_url       text,
  project_name       text,
  project_location   text,
  province           text check (province is null or province in ('BC', 'AB')),
  project_status     text check (project_status is null or project_status in ('tendering', 'awarded', 'preconstruction', 'underway', 'pipeline')),
  project_est_start  date,
  priority           smallint check (priority is null or priority between 1 and 4),
  call_date          date,
  suggested_opener   text,
  voicemail_script   text,
  outcome            text check (outcome is null or outcome in ('no_answer', 'voicemail', 'connected', 'meeting_booked', 'not_interested', 'wrong_contact', 'follow_up', 'quote_requested')),
  next_step          text,
  next_step_date     date,
  linkedin_status    text check (linkedin_status is null or linkedin_status in ('not_connected', 'requested', 'connected', 'messaged', 'replied')),
  source_url         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ── Conversations ────────────────────────────────────────────
create table if not exists conversations (
  id              uuid primary key default uuid_generate_v4(),
  contact_id      uuid not null references contacts(id) on delete cascade,
  contract_id     uuid references contracts(id) on delete set null,
  type            text not null default 'call'
                    check (type in ('call', 'text', 'email', 'meeting', 'in_person', 'voicemail', 'other', 'linkedin')),
  direction       text not null default 'outbound'
                    check (direction in ('outbound', 'inbound')),
  summary         text not null default '',
  next_action     text,
  follow_up_date  date,
  actor           text not null default 'Austin',
  source          text,
  external_id     text,
  created_at      timestamptz not null default now()
);

create trigger contacts_updated_at
  before update on contacts
  for each row execute function update_updated_at();

alter table contacts       enable row level security;
alter table conversations  enable row level security;

create policy "contacts_service_role_all"
  on contacts for all to service_role using (true) with check (true);

create policy "conversations_service_role_all"
  on conversations for all to service_role using (true) with check (true);

create index if not exists idx_contacts_contract      on contacts(contract_id);
create index if not exists idx_contacts_status        on contacts(status);
create index if not exists idx_conversations_contact  on conversations(contact_id);
create index if not exists idx_conversations_contract on conversations(contract_id);
create index if not exists idx_conversations_followup on conversations(follow_up_date);
create index if not exists idx_conversations_created  on conversations(created_at desc);
create unique index if not exists conversations_source_external_id_key
  on conversations (source, external_id)
  where source is not null
    and external_id is not null
    and btrim(source) <> ''
    and btrim(external_id) <> '';
create index if not exists idx_contacts_call_date_priority
  on contacts (call_date, priority)
  where call_date is not null;
create index if not exists idx_contacts_next_step_date
  on contacts (next_step_date)
  where next_step_date is not null;

-- Project-first outbound CRM tables live in migrations/025_project_crm.sql.
-- Run that file after this schema so Projects, company milestones, person
-- cards, and touchpoints exist without changing contacts or contracts.
-- Signal ranking, strike windows, follow-up drafts, and calendar items live
-- in migrations/026_signal_ranking.sql. Run that file after 025.
-- LinkedIn follow-up drafts and daily outreach activity live in
-- migrations/027_linkedin_outreach.sql. Run that file after 026.
