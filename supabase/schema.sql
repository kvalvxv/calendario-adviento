-- Base calendar database. Create your auth user first, then run this and
-- supabase/upgrade_media.sql in the Supabase SQL Editor.
create table if not exists public.advent_gifts (
  day integer primary key check (day between 1 and 24),
  title text not null default '',
  note text not null default '',
  kind text not null default 'sorpresa' check (kind in ('sorpresa','plan','detalle','carta')),
  updated_at timestamptz not null default now()
);

create table if not exists public.calendar_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.advent_gifts enable row level security;
alter table public.calendar_admins enable row level security;
grant select on public.advent_gifts to anon, authenticated;
grant insert, update, delete on public.advent_gifts to authenticated;
grant select on public.calendar_admins to authenticated;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create or replace function private.is_calendar_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.calendar_admins as admin
    where admin.user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_calendar_admin() from public;
grant execute on function private.is_calendar_admin() to anon, authenticated;

drop policy if exists "public sees only today's and past surprises" on public.advent_gifts;
drop policy if exists "admins manage surprises" on public.advent_gifts;
drop policy if exists "admins can confirm their own access" on public.calendar_admins;
create policy "public sees only today's and past surprises"
on public.advent_gifts for select to anon, authenticated
using (
  private.is_calendar_admin()
  or (
    extract(month from now() at time zone 'America/Los_Angeles') = 12
    and day <= extract(day from now() at time zone 'America/Los_Angeles')::integer
  )
);
create policy "admins manage surprises"
on public.advent_gifts for all to authenticated
using (private.is_calendar_admin())
with check (private.is_calendar_admin());
create policy "admins can confirm their own access"
on public.calendar_admins for select to authenticated
using (user_id = auth.uid());

-- Run supabase/upgrade_media.sql to add the private photo/video bucket and
-- the public release-date rules for media.
