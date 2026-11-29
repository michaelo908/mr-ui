-- Reversible removal keeps reports, source evidence, and payment credits intact.
alter table public.reader_audits add column archived_at timestamptz;
