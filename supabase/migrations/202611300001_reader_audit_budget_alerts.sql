create table if not exists public.reader_audit_budget_alerts (
  day date not null,
  threshold integer not null check (threshold in (70, 90)),
  status text not null check (status in ('sending', 'pending', 'sent')),
  lease uuid,
  lease_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (day, threshold)
);
alter table public.reader_audit_budget_alerts enable row level security;
revoke all on public.reader_audit_budget_alerts from public, anon, authenticated;
grant select, update on public.reader_audit_budget_alerts to service_role;

create or replace function public.claim_reader_audit_budget_alert(p_day date, p_threshold integer, p_lease uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.reader_audit_budget_alerts(day, threshold, status, lease, lease_until)
  values (p_day, p_threshold, 'sending', p_lease, now() + interval '5 minutes')
  on conflict (day, threshold) do update
    set status = 'sending', lease = p_lease, lease_until = now() + interval '5 minutes', updated_at = now()
    where (reader_audit_budget_alerts.status = 'sending' and reader_audit_budget_alerts.lease_until < now())
       or (reader_audit_budget_alerts.status = 'pending' and reader_audit_budget_alerts.updated_at < now() - interval '1 minute');
  return found;
end $$;
revoke all on function public.claim_reader_audit_budget_alert(date, integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_reader_audit_budget_alert(date, integer, uuid) to service_role;
