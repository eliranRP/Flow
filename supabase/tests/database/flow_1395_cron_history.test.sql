-- FLOW-1395: pg_cron run history is purged daily, keeping 14 days. The job exists with its schedule
-- and command, and its command deletes the old runs and keeps the recent ones.
-- The inserts are rolled back, so the test leaves no rows behind.

begin;

select plan(7);

select ok(
  not exists (select 1 from pg_extension where extname = 'pg_cron')
    or exists (select 1 from cron.job where jobname = 'flow-cron-history-purge' and schedule = '17 3 * * *'),
  'flow-cron-history-purge runs daily at 03:17 where pg_cron is installed'
);
select ok(
  not exists (select 1 from pg_extension where extname = 'pg_cron')
    or exists (select 1 from cron.job where jobname = 'flow-cron-history-purge'
      and command like '%delete from cron.job_run_details%end_time < now() - interval ''14 days''%'
      and command like '%end_time is null and start_time < now() - interval ''14 days''%'),
  'flow-cron-history-purge deletes the run history that ended, or started without ending, more than 14 days ago'
);

insert into cron.job_run_details (jobid, runid, database, username, command, status, start_time, end_time)
values
  (0, 91395001, 'postgres', 'postgres', 'f1395 old run', 'succeeded',
    now() - interval '20 days', now() - interval '20 days'),
  (0, 91395002, 'postgres', 'postgres', 'f1395 recent run', 'succeeded',
    now() - interval '2 days', now() - interval '2 days'),
  (0, 91395003, 'postgres', 'postgres', 'f1395 cut-off run', 'failed',
    now() - interval '20 days', null),
  (0, 91395004, 'postgres', 'postgres', 'f1395 running run', 'running',
    now() - interval '1 hour', null);

select lives_ok(
  $$ do $x$ begin execute (select command from cron.job where jobname = 'flow-cron-history-purge'); end $x$ $$,
  'the purge job command runs'
);
select ok(
  not exists (select 1 from cron.job_run_details where runid = 91395001),
  'a run that ended 20 days ago is deleted'
);
select ok(
  exists (select 1 from cron.job_run_details where runid = 91395002),
  'a run that ended 2 days ago is kept'
);
select ok(
  not exists (select 1 from cron.job_run_details where runid = 91395003),
  'a run cut off 20 days ago with no end time is deleted'
);
select ok(
  exists (select 1 from cron.job_run_details where runid = 91395004),
  'a run still going, with no end time yet, is kept'
);

select * from finish();
rollback;
