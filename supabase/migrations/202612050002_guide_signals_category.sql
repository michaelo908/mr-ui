alter table public.gravitas_signals drop constraint if exists gravitas_signals_category_check;
alter table public.gravitas_signals add constraint gravitas_signals_category_check check (category in ('acquisition','discovery','analysis','engagement','workflow','purchase','audit','guide'));
