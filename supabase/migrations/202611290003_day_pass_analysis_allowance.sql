-- Staging preparation: each purchased pass supplies ten analysis slots.
begin;
create table public.gravitas_day_pass_analyses (
  analysis_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  grant_id text not null references public.gravitas_day_pass_grants(event_id),
  status text not null check (status in ('reserved', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.gravitas_day_pass_analyses enable row level security;
revoke all on public.gravitas_day_pass_analyses from public, anon, authenticated;
grant select, insert, update, delete on public.gravitas_day_pass_analyses to service_role;

create function public.reserve_day_pass_analysis(p_user uuid, p_analysis uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare selected_grant text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  -- A terminated request cannot hold a slot forever. The API's execution limit
  -- is five minutes; this recovery window is deliberately longer.
  delete from gravitas_day_pass_analyses where user_id=p_user and status='reserved' and created_at<now()-interval '15 minutes';
  if exists(select 1 from gravitas_day_pass_analyses where analysis_id=p_analysis) then
    raise exception 'Analysis already recorded or in progress';
  end if;
  select g.event_id into selected_grant from gravitas_day_pass_grants g
    where g.user_id=p_user and g.purchase_time<=now() and g.expires_at>now()
      and (select count(*) from gravitas_day_pass_analyses a where a.grant_id=g.event_id)<10
    order by g.expires_at, g.purchase_time, g.event_id limit 1;
  if selected_grant is null then return false; end if;
  insert into gravitas_day_pass_analyses(analysis_id,user_id,grant_id,status)
    values(p_analysis,p_user,selected_grant,'reserved');
  return true;
end $$;

create function public.finish_day_pass_analysis(p_user uuid,p_analysis uuid,p_success boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if p_success then
    update gravitas_day_pass_analyses set status='completed',updated_at=now()
      where user_id=p_user and analysis_id=p_analysis and status='reserved';
  else
    delete from gravitas_day_pass_analyses where user_id=p_user and analysis_id=p_analysis and status='reserved';
  end if;
end $$;

create function public.remaining_day_pass_analyses(p_user uuid)
returns integer language plpgsql security definer set search_path=public as $$
declare remaining integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  delete from gravitas_day_pass_analyses where user_id=p_user and status='reserved' and created_at<now()-interval '15 minutes';
  select coalesce(sum(greatest(0,10-(select count(*) from gravitas_day_pass_analyses a where a.grant_id=g.event_id))),0)::integer into remaining
    from gravitas_day_pass_grants g where g.user_id=p_user and g.purchase_time<=now() and g.expires_at>now();
  return remaining;
end
$$;
revoke all on function public.reserve_day_pass_analysis(uuid,uuid), public.finish_day_pass_analysis(uuid,uuid,boolean), public.remaining_day_pass_analyses(uuid) from public, anon, authenticated;
grant execute on function public.reserve_day_pass_analysis(uuid,uuid), public.finish_day_pass_analysis(uuid,uuid,boolean), public.remaining_day_pass_analyses(uuid) to service_role;
commit;
