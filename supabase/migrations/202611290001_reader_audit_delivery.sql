-- Staging: one independently retryable delivery per saved report.
begin;
create table public.reader_audit_deliveries (
  audit_id uuid primary key references public.reader_audits(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sending','sent')),
  lease uuid, lease_until timestamptz, attempts integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.reader_audit_deliveries enable row level security;
revoke all on public.reader_audit_deliveries from public, anon, authenticated;
grant all on public.reader_audit_deliveries to service_role;
create function public.claim_reader_audit_delivery(p_id uuid,p_lease uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
  update reader_audit_deliveries set status='sending', lease=p_lease, lease_until=now()+interval '5 minutes',
    attempts=attempts+1, updated_at=now()
  where audit_id=p_id and (status='pending' or (status='sending' and lease_until < now()));
  return found;
end $$;
revoke all on function public.claim_reader_audit_delivery(uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_reader_audit_delivery(uuid,uuid) to service_role;
commit;
