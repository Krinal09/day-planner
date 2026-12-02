-- Showing Day Planner schema
-- Run in the Supabase SQL editor, or with `supabase db push`.

create extension if not exists pgcrypto;

-- One row per city: the latest normalised forecast from Open-Meteo.
-- The app refreshes a row when it is older than the TTL (60 min), and keeps
-- serving the old row (flagged as stale) if Open-Meteo is down.
create table if not exists public.weather_cache (
  city_id     text primary key,
  payload     jsonb not null,
  fetched_at  timestamptz not null default now()
);

create table if not exists public.showings (
  id                uuid primary key default gen_random_uuid(),
  property_address  text not null check (char_length(property_address) between 3 and 300),
  city_id           text not null check (city_id in
                      ('brampton','mississauga','toronto','vaughan','oakville','milton','markham','richmond-hill','burlington')),
  showing_date      date not null,                       -- Toronto local date
  slot_start        smallint not null check (slot_start in (10, 12, 14, 16)),  -- Toronto local hour; slots are 2h
  agent_name        text not null check (char_length(agent_name) between 1 and 100),
  -- Forecast snapshot at booking time, so we can tell when it "turned bad".
  -- Null when the date was beyond the forecast window or weather was unavailable.
  booked_score      smallint check (booked_score between 0 and 100),
  booked_label      text check (booked_label in ('Great','Good','Fair','Poor')),
  booked_summary    text,
  created_at        timestamptz not null default now()
);

-- The same property can't be booked twice for the same slot.
create unique index if not exists showings_property_slot_unique
  on public.showings (lower(property_address), showing_date, slot_start);

create index if not exists showings_upcoming_idx on public.showings (showing_date, slot_start);

-- RLS on with no policies: the browser never talks to Supabase directly.
-- Only the Next.js server (secret key, bypasses RLS) reads and writes.
alter table public.weather_cache enable row level security;
alter table public.showings      enable row level security;

revoke all on public.weather_cache, public.showings from anon, authenticated;
