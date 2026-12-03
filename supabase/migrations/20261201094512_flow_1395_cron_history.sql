-- FLOW-1395: pg_cron keeps two weeks of run history, not all of it.
--
-- cron.job_run_details gets one row per run of every job, and pg_cron never deletes them: production
-- held 54,553 rows (101 MB of a 153 MB database), back to 2026-09-29. FLOW-1383's flow-audit-seal runs
-- every 5 minutes on top of that. This migration schedules a daily job that deletes the rows that
-- ended more than 14 days ago (the pattern Supabase documents for pg_cron). It also deletes runs with no
-- end time that started more than 14 days ago: when pg_cron restarts it marks a run it cut off as failed
-- but leaves its end_time empty, and those rows would otherwise stay forever. A run still going has a
-- recent start_time and is kept.
--
-- The job runs at 03:17 UTC. No other scheduled job uses that minute (checked against production's
-- cron.job on 2026-12-03): the 5-minute jobs run at multiples of 5, the hourly ones at :00 and :23,
-- mercury-refresh at 03:00, 11:00 and 19:00, treasury-yields at 41 past every fourth hour, and the
-- daily ones at 00:41, 00:47, 02:07 and 03:19.
--
-- Nothing in the app or in flow-mcp reads cron.job_run_details. The only reader was private.health()
-- (20261012010000), which 20261012020000 drops.
--
-- A plain DELETE leaves the table's file the same size: Postgres reuses the freed pages for new rows,
-- so the table stops growing, but the file only shrinks after a one-time VACUUM FULL
-- cron.job_run_details (or pg_repack). That takes an ACCESS EXCLUSIVE lock, so it is not run here.

begin;

-- ---------------------------------------------------------------------------
-- The daily job. Missing pg_cron skips it with a notice, as the other jobs do.
-- ---------------------------------------------------------------------------
do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'flow-cron-history-purge skipped: pg_cron is missing';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-cron-history-purge') then
    perform cron.unschedule('flow-cron-history-purge');
  end if;
  perform cron.schedule(
    'flow-cron-history-purge',
    '17 3 * * *',
    $job$ delete from cron.job_run_details
      where end_time < now() - interval '14 days'
         or (end_time is null and start_time < now() - interval '14 days'); $job$
  );
end
$cron$;

commit;
