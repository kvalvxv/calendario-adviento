-- Run this migration in the Supabase SQL Editor after schema.sql and upgrade_media.sql.
begin;

create table if not exists public.advent_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('recipient', 'admin')),
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_by uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint advent_push_subscriptions_endpoint_role_unique unique (endpoint, role),
  constraint advent_push_subscriptions_role_owner_check check (
    (role = 'recipient' and created_by is null)
    or (role = 'admin' and created_by is not null)
  )
);

create table if not exists public.advent_notification_events (
  day integer not null check (day between 1 and 24),
  event_type text not null check (event_type in ('recipient_available', 'admin_missing')),
  sent_at timestamptz not null default now(),
  primary key (day, event_type)
);

alter table public.advent_push_subscriptions enable row level security;
alter table public.advent_notification_events enable row level security;

grant insert, delete on public.advent_push_subscriptions to anon, authenticated;
grant select on public.advent_push_subscriptions to authenticated;

drop policy if exists "recipient devices can subscribe" on public.advent_push_subscriptions;
drop policy if exists "admins can subscribe their devices" on public.advent_push_subscriptions;
drop policy if exists "owners can remove their subscriptions" on public.advent_push_subscriptions;
drop policy if exists "admins can view their own subscriptions" on public.advent_push_subscriptions;

create policy "recipient devices can subscribe"
on public.advent_push_subscriptions for insert to anon, authenticated
with check (role = 'recipient' and created_by is null);

create policy "admins can subscribe their devices"
on public.advent_push_subscriptions for insert to authenticated
with check (role = 'admin' and created_by = auth.uid() and private.is_calendar_admin());

create policy "owners can remove their subscriptions"
on public.advent_push_subscriptions for delete to anon, authenticated
using (
  (role = 'recipient' and created_by is null)
  or (role = 'admin' and created_by = auth.uid() and private.is_calendar_admin())
);

create policy "admins can view their own subscriptions"
on public.advent_push_subscriptions for select to authenticated
using (role = 'admin' and created_by = auth.uid() and private.is_calendar_admin());

-- Notification event records are private to the Edge Function's service-role client.
revoke all on public.advent_notification_events from anon, authenticated;
revoke all on public.advent_push_subscriptions from anon;
grant usage on schema public to anon, authenticated;

commit;
