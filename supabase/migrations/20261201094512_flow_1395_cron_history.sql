-- FLOW-1395: pg_cron keeps two weeks of run history, not all of it.
--
-- cron.job_run_details gets one row per run of every job, and pg_cron never deletes them: production
-- held 54,553 rows (101 MB of a 153 MB database), back to 2026-09-29. FLOW-1383's flow-audit-seal runs
-- every 5 minutes on top of that. This migration schedules a daily job that deletes the rows that
-- ended more than 14 days ago (the pattern Supabase documents for pg_cron).
--
-- The job runs at 03:17 UTC. No other scheduled job in the migrations uses that minute: the daily ones
-- run at 00:41, 00:47, 02:07, 03:00 and 03:19, the hourly one at :23, and the 5-minute seal at multiples
-- of 5.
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
    $job$ delete from cron.job_run_details where end_time < now() - interval '14 days'; $job$
  );
end
$cron$;

commit;
