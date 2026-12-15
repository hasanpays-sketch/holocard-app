-- HoloCard database. Supabase → SQL Editor → paste → Run (once).

create table if not exists cards (
  id uuid primary key,
  slug text unique not null,
  status text not null default 'draft',      -- draft | paid | refunded
  order_id text unique,
  gen_status text not null default '',       -- '' | generating | review | needs_attention | failed | live
  nfc_status text not null default '',       -- '' | to_write | shipped | delivered
  look_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  data jsonb not null                         -- the whole card; new fields need no migration
);
create index if not exists cards_paid_idx on cards (status, paid_at desc);
create index if not exists cards_gen_idx on cards (gen_status);
create index if not exists cards_look_idx on cards (look_at);

-- Editable catalogue: plans ("tiers") and outfits, edited in /admin
create table if not exists catalog (
  kind text primary key,                      -- 'tiers' | 'outfits'
  data jsonb not null
);

-- Only the server (service role key) reads and writes these tables.
alter table cards enable row level security;
alter table catalog enable row level security;

-- Public bucket for photos, voices and videos. File names are random and unguessable.
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 52428800)
on conflict (id) do update set public = true;

-- OPTIONAL: check video progress every 5 minutes (backup for missed Higgsfield callbacks).
-- Turn on the pg_cron and pg_net extensions (Database → Extensions), then run with your values:
-- select cron.schedule('holocard-poll', '*/5 * * * *', $$
--   select net.http_get(url := 'https://app.holocard.in/api/cron/poll?key=YOUR_CRON_SECRET');
-- $$);
