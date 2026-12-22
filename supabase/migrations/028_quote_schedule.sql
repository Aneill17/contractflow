-- 028_quote_schedule.sql
-- Additive tender-quote schedule for ContractFlow.
-- Does not delete, truncate, or rewrite existing contracts, quotes, or documents.
--
-- PASTE THE CONTENTS OF THIS FILE into the Supabase SQL editor and click Run.
-- Do not paste the filename. Safe to re-run.

alter table public.contracts add column if not exists quote_schedule jsonb;
