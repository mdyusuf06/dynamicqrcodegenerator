-- Dynamic QR Code Manager — Supabase Postgres Schema
-- Run this entire script in the Supabase SQL Editor.

-- 1. Create codes table
create table if not exists public.codes (
  id text primary key,
  number bigint generated always as identity unique not null,
  name text null,
  type text not null default 'normal',
  direct boolean not null default false,
  upi_id text null,
  upi_name text null,
  picker boolean not null default true,
  destination text null,
  locked boolean not null default false,
  scan_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migration for existing tables:
-- alter table public.codes
--   add column if not exists name text,
--   add column if not exists type text not null default 'normal',
--   add column if not exists direct boolean not null default false,
--   add column if not exists upi_id text null,
--   add column if not exists upi_name text null;
-- alter table codes add column if not exists picker boolean default true;

-- 2. Index on sequential number for fast ordering and lookup
create index if not exists idx_codes_number on public.codes (number);

-- 3. Automatic updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_codes_updated_at on public.codes;
create trigger trg_codes_updated_at
before update on public.codes
for each row
execute function public.set_updated_at();

-- 4. Atomic scan_count increment RPC
-- Keeps updated_at untouched on scans so updated_at reflects configuration/edits,
-- or update if desired; atomic update avoids race conditions on concurrent scans.
create or replace function public.increment_scan(code_id text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  new_count integer;
begin
  update public.codes
  set scan_count = scan_count + 1
  where id = code_id
  returning scan_count into new_count;

  return new_count;
end;
$$;

-- 5. Row Level Security (RLS)
-- Enable RLS with NO public policies so anon / publishable keys cannot read or write anything.
-- Only the backend server using SUPABASE_SERVICE_ROLE_KEY can access this table.
alter table public.codes enable row level security;
