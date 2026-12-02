-- FLOW-1384 (decision 0273; the owner, 2026-12-02): Flow is for US companies, so SUMIT goes. The lines
-- already imported from SUMIT stay as history: transactions with source 'sumit', their parts, files,
-- notes, review rows, held changes and the suppliers, customers and projects they name are not touched.
--
-- 1. pg_cron: flow-sumit-daily and flow-sumit-drain are unscheduled when they are still there (both
--    were replaced by flow-connector-daily and flow-connector-drain; this only makes sure). Skipped
--    when pg_cron is missing. flow-connector-daily and flow-connector-drain stay: with no SUMIT
--    connection they queue and post nothing for SUMIT. Vault flow_sync_url is not changed: the other
--    jobs derive their URLs from it.
-- 2. The live connection: the SUMIT rows of connector_refresh_requests, connector_connections (the
--    sealed key and its wrapped DEK go with the row: the key is destroyed), party_external_refs (only
--    the SUMIT sync looked them up) and connector_skips are deleted.
-- 3. replace_connector_connection, patched with a counted anchor: its SUMIT branch called
--    replace_sumit_connection; it now refuses ('SUMIT is no longer supported'), so no SUMIT key can be
--    stored again. The Mercury path is unchanged.
-- 4. The views public.sumit_connections, public.sumit_refresh_requests and
--    public.sumit_connection_status (with their instead-of triggers) and every SUMIT-only function are
--    dropped: disconnect_sumit, note_sumit_rejection, replace_sumit_connection, stamp_sumit_sync,
--    sumit_status, upsert_sumit_documents, upsert_sumit_window, list_due_refresh_requests and
--    note_sync_failure (sumit-sync's drain), map_budget_section (SUMIT budget sections),
--    private.schedule_sumit_daily, private.schedule_drain, private.sumit_connection_rows,
--    private.sumit_connections_write and private.sumit_refresh_requests_write.
--
-- Kept: the enum values txn_source 'sumit' and connector_provider 'sumit', the CHECKs that name them
-- (transactions_source_currency, connector_connections_kek_ref_name, review_queue_skipped_by_chk), the
-- columns suppliers/customers.sumit_external_id, projects.sumit_budget_section_id and
-- companies.last_sumit_company_id (they hold the history's ids; company_pnl and get_project return the
-- section id), and the shared functions' SUMIT branches that call nothing dropped
-- (upsert_connector_lines, disconnect_connector, unpaid_overview, private.clean_provider_meta,
-- private.is_connector_source, private.schedule_connector_jobs).
--
-- Rows: production has one SUMIT connection (deleted here) and 75 SUMIT lines (kept). Signatures of
-- the kept functions do not change. CLI 2.118.0 runs each statement on its own. This file is one
-- transaction.

begin;

set local lock_timeout = '5s';

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- ---------------------------------------------------------------------------
-- 1. The SUMIT cron jobs, when they are still scheduled.
do $cron$
declare
  job text;
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    return;
  end if;
  foreach job in array array['flow-sumit-daily', 'flow-sumit-drain']
  loop
    if exists (select 1 from cron.job j where j.jobname = job) then
      perform cron.unschedule(job);
    end if;
  end loop;
end
$cron$;

-- ---------------------------------------------------------------------------
-- 2. The live connection and what only its sync read.
delete from public.connector_refresh_requests where provider = 'sumit';
delete from public.connector_connections where provider = 'sumit';
delete from public.party_external_refs where provider = 'sumit';
delete from public.connector_skips where provider = 'sumit';

-- ---------------------------------------------------------------------------
-- 3. replace_connector_connection refuses SUMIT (before replace_sumit_connection is dropped).
do $patch$
declare
  def text;
  a_branch constant text := $a$  if p_provider = 'sumit' then
    perform public.replace_sumit_connection(
      p_company,
      (p_settings->>'sumit_company_id')::bigint,
      p_key_ciphertext,
      p_key_nonce,
      p_dek_ciphertext,
      p_dek_nonce,
      p_kek_version,
      p_envelope_version,
      true
    );
    return;
  end if;
$a$;
begin
  def := pg_get_functiondef(
    'public.replace_connector_connection(uuid,public.connector_provider,text,text,text,text,text,text,boolean,jsonb,smallint,boolean,jsonb)'::regprocedure);
  if pg_temp.anchor_count(def, a_branch) <> 1 then
    raise exception 'replace_connector_connection is not the expected definition';
  end if;
  def := replace(def, a_branch, $n$  -- FLOW-1384: SUMIT was removed (decision 0273).
  if p_provider = 'sumit' then
    raise exception 'SUMIT is no longer supported';
  end if;
$n$);
  execute def;
end
$patch$;

-- ---------------------------------------------------------------------------
-- 4. The SUMIT views and functions.
drop view public.sumit_connection_status;
drop view public.sumit_connections;
drop view public.sumit_refresh_requests;

drop function public.disconnect_sumit();
drop function public.note_sumit_rejection(uuid, text);
drop function public.replace_sumit_connection(uuid, bigint, text, text, text, text, text, text, boolean);
drop function public.stamp_sumit_sync(uuid);
drop function public.sumit_status();
drop function public.upsert_sumit_documents(uuid, jsonb);
drop function public.upsert_sumit_window(uuid, jsonb, boolean, jsonb);
drop function public.list_due_refresh_requests(integer);
drop function public.note_sync_failure(uuid, text);
drop function public.map_budget_section(bigint, uuid, text);
drop function private.schedule_sumit_daily();
drop function private.schedule_drain();
drop function private.sumit_connection_rows();
drop function private.sumit_connections_write();
drop function private.sumit_refresh_requests_write();

-- A refresh asks only for a connector that still exists: SUMIT is refused, so no member can queue a
-- request the drain would send to a removed function.
do $refresh$
declare
  def text;
  anchor constant text := $a$  cid := private.current_company_id();
  if cid is null then
    raise exception 'no company';
  end if;$a$;
begin
  def := pg_get_functiondef('public.request_connector_refresh(public.connector_provider)'::regprocedure);
  if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'request_connector_refresh is not the expected definition';
  end if;
  execute replace(def, anchor, anchor || $n$
  if p_provider = 'sumit' then
    raise exception 'SUMIT is no longer supported';
  end if;$n$);
end
$refresh$;

commit;
