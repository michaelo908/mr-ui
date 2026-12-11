create table public.google_ads_link_purchases (
  transaction_id text not null,
  livemode boolean not null,
  token_hash text not null,
  value numeric not null check (value > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  primary key (transaction_id, livemode)
);

create index google_ads_link_purchases_token
  on public.google_ads_link_purchases (token_hash, livemode, created_at desc);

alter table public.google_ads_link_purchases enable row level security;
revoke all on public.google_ads_link_purchases from public, anon, authenticated;
grant select, insert on public.google_ads_link_purchases to service_role;
