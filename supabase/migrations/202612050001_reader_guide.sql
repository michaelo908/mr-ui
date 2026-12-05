-- Public downloadable guide and durable evidence of the wording accepted at signup.
insert into storage.buckets (id, name, public)
values ('reader-side-guides', 'reader-side-guides', true)
on conflict (id) do update set public = true;

create table if not exists public.reader_guide_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  first_name text not null,
  consent_version text not null,
  consent_text text not null,
  created_at timestamptz not null default now(),
  mailchimp_outcome text,
  delivery_outcome text
);
alter table public.reader_guide_signups enable row level security;

grant select, insert, update on public.reader_guide_signups to service_role;
