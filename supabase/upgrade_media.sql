-- Run once in Supabase SQL Editor to enable private images and videos.
begin;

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

drop function if exists public.is_calendar_admin(uuid);

create table if not exists public.advent_gift_media (
  id uuid primary key default gen_random_uuid(),
  day integer not null references public.advent_gifts(day) on delete cascade,
  storage_path text not null unique,
  mime_type text not null,
  media_type text not null check (media_type in ('image', 'video')),
  created_at timestamptz not null default now()
);

alter table public.advent_gift_media enable row level security;
grant select on public.advent_gift_media to anon, authenticated;
grant insert, update, delete on public.advent_gift_media to authenticated;

drop policy if exists "public sees released gift media" on public.advent_gift_media;
drop policy if exists "admins manage gift media" on public.advent_gift_media;
create policy "public sees released gift media"
on public.advent_gift_media for select to anon, authenticated
using (
  private.is_calendar_admin()
  or (
    extract(month from now() at time zone 'America/Los_Angeles') = 12
    and day <= extract(day from now() at time zone 'America/Los_Angeles')::integer
  )
);
create policy "admins manage gift media"
on public.advent_gift_media for all to authenticated
using (private.is_calendar_admin())
with check (private.is_calendar_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'advent-media', 'advent-media', false, 6291456,
  array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','video/mp4','video/webm','video/quicktime']
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "admins manage private advent media" on storage.objects;
drop policy if exists "public reads released advent media" on storage.objects;
create policy "admins manage private advent media"
on storage.objects for all to authenticated
using (bucket_id = 'advent-media' and private.is_calendar_admin())
with check (bucket_id = 'advent-media' and private.is_calendar_admin());
create policy "public reads released advent media"
on storage.objects for select to anon, authenticated
using (
  bucket_id = 'advent-media'
  and (
    private.is_calendar_admin()
    or (
      extract(month from now() at time zone 'America/Los_Angeles') = 12
      and (storage.foldername(name))[1] ~ '^day-(0[1-9]|1[0-9]|2[0-4])$'
      and exists (
        select 1
        from public.advent_gift_media as media
        where media.storage_path = name
          and media.day <= extract(day from now() at time zone 'America/Los_Angeles')::integer
      )
    )
  )
);

commit;
