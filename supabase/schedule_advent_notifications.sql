-- Run after push_notifications.sql and after saving the two Vault secrets below.
-- Vault secrets required:
--   advent_project_url       = https://YOUR_PROJECT_REF.supabase.co
--   advent_service_role_key  = your Supabase service_role key
--
-- Supabase Cron uses UTC. 05:05 UTC = 00:05 in America/Bogota.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid)
from cron.job
where jobname = 'advent-gift-reminder-colombia';

select cron.schedule(
  'advent-gift-reminder-colombia',
  '5 5 * 12 *',
  $$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'advent_project_url'
    ) || '/functions/v1/send-advent-notification',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'advent_service_role_key'
      ),
      'apikey', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'advent_service_role_key'
      )
    ),
    body := jsonb_build_object('mode', 'daily')
  );
  $$
);
