-- FLOW-1389, FLOW-1390, FLOW-1391. The review leftovers of fixed assets, bank reconciliation and the
-- SUMIT removal.
--
-- Bank reconciliation (FLOW-1390):
-- - A start compares the statement date with the company's local day (private.flow_today()), not UTC.
-- - An undo that would put back a line another statement has cleared since answers conflict (it was a
--   raw unique violation of bank_reconciliation_lines_once).
--
-- Fixed assets (FLOW-1389):
-- - prior_through is kept as its month's last day: the months it covers are whole months, and the hand
--   depreciation it adopts (unadopted_manual_minor) counts through that day. A day in the current month
--   is allowed (the month is not due yet); a month after today, or after the disposal's month, is not.
-- - A person cannot change the description of a posted month's entry, a depreciation month's or a
--   prepaid month's: update_journal_entry refuses the depreciation entry as it does the prepaid one,
--   and a trigger refuses a description change of either by a person (the schedules' own writers set
--   flow.prepaid_apply and pass). The other columns were held already (transactions_prepaid_held).
-- - The close refusal says what holds the month: the daily job posts it.
--
-- Both: a statement timeout (57014, query_canceled), which `when others` does not catch, is answered
-- as unavailable / retry by the seven writes and is not stored under the idempotency key.
--
-- Function URLs (FLOW-1391): the jobs and refresh_treasury_yields took their URL by replacing
-- /sumit-sync in Vault flow_sync_url, and skipped when the path was another. private.function_url
-- takes the functions base from flow_sync_url (the part through /functions/v1, whatever follows it),
-- so flow_sync_url can name any function or none. The jobs are scheduled again with it.

begin;

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- ---------------------------------------------------------------------------
-- 1. Writes: a statement timeout is a retry, not a stored refusal.
-- ---------------------------------------------------------------------------
do $retry$
declare
  def text;
  fn text;
  anchor constant text := $a$    when deadlock_detected or serialization_failure or lock_not_available then$a$;
begin
  foreach fn in array array[
    'public.mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)',
    'public.mcp_clear_reconciliation_lines(text,uuid,uuid[],boolean)',
    'public.mcp_set_reconciliation(text,uuid,text,text)',
    'public.mcp_create_fixed_asset(text,text,text,date,bigint,uuid,bigint,bigint,numeric,uuid,bigint,date,text,text)',
    'public.mcp_update_fixed_asset(text,uuid,jsonb)',
    'public.mcp_dispose_fixed_asset(text,uuid,date,text,bigint)',
    'public.mcp_delete_fixed_asset(text,uuid)'
  ] loop
    def := pg_get_functiondef(fn::regprocedure);
    if pg_temp.anchor_count(def, anchor) <> 1 then
      raise exception '% is not the expected definition', fn;
    end if;
    execute replace(def, anchor,
      $n$    when deadlock_detected or serialization_failure or lock_not_available or query_canceled then$n$);
  end loop;
end
$retry$;

-- ---------------------------------------------------------------------------
-- 2. Bank reconciliation.
-- ---------------------------------------------------------------------------
do $start$
declare
  def text;
  anchor constant text := $a$    if p_statement_date > current_date then$a$;
begin
  def := pg_get_functiondef('public.mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'mcp_start_reconciliation is not the expected definition';
  end if;
  execute replace(def, anchor, $n$    if p_statement_date > private.flow_today() then$n$);
end
$start$;

create or replace function private.undo_reconcile_write(p_company uuid, p_write private.mcp_writes)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid := (p_write.prior ->> 'reconciliation_id')::uuid;
  target jsonb := p_write.prior -> 'before' -> 'reconciliation';
begin
  perform 1 from public.bank_reconciliations x where x.company_id = p_company and x.id = rid for update;
  if private.reconcile_snapshot(p_company, rid) is distinct from p_write.prior -> 'after' then
    return private.mcp_error('conflict', 'conflict');
  end if;
  -- Undoing a finish or a reopen changes a finished statement: only the account's latest, as reopen.
  if p_write.kind in ('reconcile_finish', 'reconcile_reopen') and exists (
    select 1 from public.bank_reconciliations x
    where x.company_id = p_company and x.bank_account_id = target ->> 'bank_account_id'
      and x.statement_date > (target ->> 'statement_date')::date)
  then
    return private.mcp_refused('reopen the later reconciliation first');
  end if;
  -- Undoing a delete puts the statement back only while no other took its place.
  if p_write.kind = 'reconcile_delete' and exists (
    select 1 from public.bank_reconciliations x
    where x.company_id = p_company and x.bank_account_id = target ->> 'bank_account_id' and x.id <> rid
      and (x.status = 'open' or x.statement_date >= (target ->> 'statement_date')::date))
  then
    return private.mcp_error('conflict', 'conflict');
  end if;
  -- FLOW-1390: nor while another statement has cleared one of its lines since (a line is cleared once).
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_write.prior -> 'before' -> 'lines', '[]'::jsonb)) l
    join public.bank_reconciliation_lines o
      on o.company_id = p_company and o.transaction_id = (l ->> 'transaction_id')::uuid
    where o.reconciliation_id <> rid)
  then
    return private.mcp_error('conflict', 'conflict');
  end if;
  perform set_config('flow.audit_reason', 'undo ' || p_write.kind, true);
  perform private.reconcile_apply(p_company, rid, p_write.prior -> 'before');
  perform set_config('flow.audit_reason', '', true);
  update private.mcp_writes set undone_at = clock_timestamp() where id = p_write.id and undone_at is null;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('kind', p_write.kind, 'id', rid));
end;
$$;

revoke all on function private.undo_reconcile_write(uuid, private.mcp_writes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Fixed assets: prior_through is a month.
-- ---------------------------------------------------------------------------
create or replace function private.fa_check(p_company uuid, a public.fixed_assets)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if a.placed_in_service > current_date then
    raise exception 'placed_in_service is after today';
  end if;
  if a.project_id is not null
    and not exists (select 1 from public.projects p where p.company_id = p_company and p.id = a.project_id)
  then
    raise exception 'project not found';
  end if;
  if a.land_minor + a.salvage_minor >= a.cost_basis_minor then
    raise exception 'land and salvage must be below the cost basis';
  end if;
  if a.salvage_minor > 0 and a.asset_class <> 'straight_line' then
    raise exception 'salvage is only for straight_line';
  end if;
  -- FLOW-1389: prior_through is its month's last day; the month counts while it has begun.
  if a.prior_through is not null and date_trunc('month', a.prior_through)::date > current_date then
    raise exception 'prior_through is after today';
  end if;
  if a.prior_through is not null and a.prior_through < a.placed_in_service then
    raise exception 'prior_through is before placed_in_service';
  end if;
  if a.prior_depreciation_minor > a.cost_basis_minor - a.land_minor - a.salvage_minor then
    raise exception 'prior depreciation is above the depreciable basis';
  end if;
  if a.disposed_on is not null and (a.disposed_on < a.placed_in_service or a.disposed_on > current_date) then
    raise exception 'disposed_on must be between placed_in_service and today';
  end if;
  if a.disposed_on is not null and a.prior_through is not null
    and date_trunc('month', a.prior_through)::date > a.disposed_on
  then
    raise exception 'prior_through is after disposed_on';
  end if;
end;
$$;

revoke all on function private.fa_check(uuid, public.fixed_assets) from public, anon, authenticated, service_role;

do $prior$
declare
  def text;
  fn text;
  a_create constant text := $a$    a.prior_through := p_prior_through;$a$;
  a_update constant text := $a$    if p_changes ? 'prior_through' then a.prior_through := (p_changes ->> 'prior_through')::date; end if;$a$;
begin
  fn := 'public.mcp_create_fixed_asset(text,text,text,date,bigint,uuid,bigint,bigint,numeric,uuid,bigint,date,text,text)';
  def := pg_get_functiondef(fn::regprocedure);
  if pg_temp.anchor_count(def, a_create) <> 1 then
    raise exception 'mcp_create_fixed_asset is not the expected definition';
  end if;
  execute replace(def, a_create,
    $n$    a.prior_through := (date_trunc('month', p_prior_through) + interval '1 month - 1 day')::date;$n$);

  def := pg_get_functiondef('public.mcp_update_fixed_asset(text,uuid,jsonb)'::regprocedure);
  if pg_temp.anchor_count(def, a_update) <> 1 then
    raise exception 'mcp_update_fixed_asset is not the expected definition';
  end if;
  execute replace(def, a_update, $n$    if p_changes ? 'prior_through' then
      a.prior_through := (date_trunc('month', (p_changes ->> 'prior_through')::date) + interval '1 month - 1 day')::date;
    end if;$n$);
end
$prior$;

-- The assets written before this file: the same month's last day (no row changes: the months a
-- prior_through covers are the months that have begun by it).
update public.fixed_assets
set prior_through = (date_trunc('month', prior_through) + interval '1 month - 1 day')::date
where prior_through is not null
  and prior_through <> (date_trunc('month', prior_through) + interval '1 month - 1 day')::date;

-- ---------------------------------------------------------------------------
-- 4. A schedule's posted entry keeps its description.
-- ---------------------------------------------------------------------------
do $editable$
declare
  def text;
  anchor constant text := $a$    raise exception 'the entry belongs to a prepaid schedule';
  end if;$a$;
begin
  def := pg_get_functiondef('private.journal_entry_editable(uuid,uuid,date)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'journal_entry_editable is not the expected definition';
  end if;
  execute replace(def, anchor, $n$    raise exception 'the entry belongs to a prepaid schedule';
  end if;
  -- FLOW-1389: a depreciation month's entry, as a prepaid month's.
  if exists (select 1 from public.depreciation_rows r where r.company_id = p_company and r.entry_id = p_txn) then
    raise exception 'the entry belongs to a depreciation schedule';
  end if;$n$);
end
$editable$;

revoke all on function private.journal_entry_editable(uuid, uuid, date) from public, anon, authenticated, service_role;

create function private.schedule_entry_description_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or coalesce(current_setting('flow.prepaid_apply', true), '') = 'on' then
    return new;
  end if;
  if exists (select 1 from public.prepaid_rows r where r.company_id = old.company_id and r.entry_id = old.id) then
    raise exception 'the entry belongs to a prepaid schedule';
  end if;
  if exists (select 1 from public.depreciation_rows r where r.company_id = old.company_id and r.entry_id = old.id) then
    raise exception 'the entry belongs to a depreciation schedule';
  end if;
  return new;
end;
$$;

revoke all on function private.schedule_entry_description_guard() from public, anon, authenticated, service_role;

create trigger transactions_schedule_entry_description
  before update of description on public.transactions
  for each row
  when (old.description is distinct from new.description)
  execute function private.schedule_entry_description_guard();

-- ---------------------------------------------------------------------------
-- 5. The close says what holds the month.
-- ---------------------------------------------------------------------------
do $close$
declare
  def text;
  old_msg constant text := 'post the due depreciation first';
  new_msg constant text := 'a due depreciation month is not posted yet: the daily job posts it at 00:47 UTC';
begin
  def := pg_get_functiondef('public.mcp_set_books_closed_through(text,date,text)'::regprocedure);
  if pg_temp.anchor_count(def, $a$raise exception 'post the due depreciation first';$a$) <> 1 then
    raise exception 'mcp_set_books_closed_through is not the expected definition';
  end if;
  execute replace(def, $a$raise exception 'post the due depreciation first';$a$,
    format('raise exception %L;', new_msg));

  def := pg_get_functiondef('private.mcp_refused(text)'::regprocedure);
  if pg_temp.anchor_count(def, quote_literal(old_msg) || ',') <> 1 then
    raise exception 'mcp_refused is not the expected definition';
  end if;
  execute replace(def, quote_literal(old_msg) || ',', quote_literal(new_msg) || ',');
end
$close$;

-- ---------------------------------------------------------------------------
-- 6. Function URLs from Vault flow_sync_url, whatever function it names.
-- ---------------------------------------------------------------------------
-- The URL of the edge function p_name: flow_sync_url's part through /functions/v1, then /p_name.
-- Null when Vault, the secret, or that path is missing.
create function private.function_url(p_name text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  u text;
begin
  begin
    execute $sql$
      select decrypted_secret from vault.decrypted_secrets where name = 'flow_sync_url' limit 1
    $sql$ into u;
  exception
    when undefined_table or invalid_schema_name then
      return null;
  end;
  u := substring(btrim(coalesce(u, '')) from '^(https?://.+/functions/v1)(/[^/]*)?/?$');
  if u is null or p_name is null or p_name !~ '^[a-z0-9-]+$' then
    return null;
  end if;
  return u || '/' || p_name;
end;
$$;

revoke all on function private.function_url(text) from public, anon, authenticated, service_role;

create or replace function private.schedule_connector_jobs()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret text;
  existing_name text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception 'flow-connector-daily requires pg_cron';
  end if;

  foreach existing_name in array ARRAY['flow-sumit-daily', 'flow-sumit-drain', 'flow-connector-daily', 'flow-connector-drain', 'flow-mercury-refresh']
  loop
    if exists (select 1 from cron.job j where j.jobname = existing_name) then
      perform cron.unschedule(existing_name);
    end if;
  end loop;

  perform cron.schedule(
    'flow-connector-daily',
    '0 3 * * *',
    $cron$
        insert into public.connector_refresh_requests (company_id, provider)
        select distinct c.company_id, c.provider
        from public.connector_connections c
        where c.provider <> 'mercury'
          and not exists (
          select 1 from public.connector_refresh_requests r
          where r.company_id = c.company_id
            and r.provider = c.provider
            and r.claimed_at is null
        );
      $cron$
  );

  perform cron.schedule(
    'flow-mercury-refresh',
    '0 3,11,19 * * *',
    $cron$
        insert into public.connector_refresh_requests (company_id, provider)
        select distinct c.company_id, c.provider
        from public.connector_connections c
        where c.provider = 'mercury'
          and not exists (
          select 1 from public.connector_refresh_requests r
          where r.company_id = c.company_id
            and r.provider = c.provider
            and r.claimed_at is null
        );
      $cron$
  );

  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice 'flow-connector-drain skipped: pg_net is missing';
    return;
  end if;

  begin
    execute $sql$
      select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1
    $sql$ into secret;
  exception
    when undefined_table or invalid_schema_name then
      secret := null;
  end;

  if secret is null or btrim(secret) = '' then
    raise notice 'flow-connector-drain skipped: cron_secret is missing';
    return;
  end if;

  if private.function_url('mercury-sync') is null then
    raise notice 'flow-connector-drain skipped: flow_sync_url is missing or has no /functions/v1 path';
    return;
  end if;

  perform cron.schedule(
    'flow-connector-drain',
    '*/5 * * * *',
    $cron$
      select net.http_post(
        url := coalesce(
          (
            select nullif(btrim(m.decrypted_secret), '')
            from vault.decrypted_secrets m
            where m.name = 'flow_mercury_sync_url'
            limit 1
          ),
          private.function_url('mercury-sync')
        ),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-flow-cron', (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'cron_secret'
            limit 1
          )
        ),
        body := '{}'::jsonb
      )
      where exists (
        select 1
        from public.connector_refresh_requests r
        left join public.connector_connections c
          on c.company_id = r.company_id
         and c.provider = r.provider
        where r.claimed_at is null
          and (c.next_attempt_at is null or c.next_attempt_at <= now())
          and c.last_error is distinct from 'auth'
          and r.provider = 'mercury'
      );
    $cron$
  );
end;
$function$;

create or replace function private.schedule_push_evening()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice 'flow-push-evening skipped: pg_cron or pg_net is missing';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-push-evening') then
    perform cron.unschedule('flow-push-evening');
  end if;

  begin
    execute $sql$
      select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1
    $sql$ into secret;
  exception
    when undefined_table or invalid_schema_name then
      secret := null;
  end;

  if secret is null or btrim(secret) = '' or private.function_url('push-send') is null then
    raise notice 'flow-push-evening skipped: cron_secret or flow_sync_url is missing';
    return;
  end if;

  perform cron.schedule(
    'flow-push-evening',
    '0 * * * *',
    $cron$
      select net.http_post(
        url := private.function_url('push-send'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-flow-cron', (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'cron_secret'
            limit 1
          )
        ),
        body := '{"kind":"evening"}'::jsonb
      )
      where private.push_evening_due();
    $cron$
  );
end;
$function$;

create or replace function private.schedule_push_kind(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  job text;
  cadence text;
  gate text;
  secret text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  case p_kind
    when 'new' then job := 'flow-push-new'; cadence := '*/5 * * * *'; gate := 'private.push_new_due()';
    when 'weekly' then job := 'flow-push-weekly'; cadence := '0 * * * *'; gate := 'private.push_weekly_due()';
    else raise exception 'unknown push kind' using errcode = '22023';
  end case;
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice '% skipped: pg_cron or pg_net is missing', job;
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = job) then
    perform cron.unschedule(job);
  end if;

  begin
    execute $sql$
      select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1
    $sql$ into secret;
  exception
    when undefined_table or invalid_schema_name then
      secret := null;
  end;

  if secret is null or btrim(secret) = '' or private.function_url('push-send') is null then
    raise notice '% skipped: cron_secret or flow_sync_url is missing', job;
    return;
  end if;

  perform cron.schedule(
    job,
    cadence,
    format(
      $cron$
        select net.http_post(
          url := private.function_url('push-send'),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-flow-cron', (
              select decrypted_secret
              from vault.decrypted_secrets
              where name = 'cron_secret'
              limit 1
            )
          ),
          body := %L::jsonb
        )
        where %s;
      $cron$,
      jsonb_build_object('kind', p_kind)::text,
      gate
    )
  );
end;
$function$;

create or replace function private.schedule_thread_purge()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'flow-thread-items-expire skipped: pg_cron is missing';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-thread-items-expire') then
    perform cron.unschedule('flow-thread-items-expire');
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-thread-files-purge') then
    perform cron.unschedule('flow-thread-files-purge');
  end if;

  perform cron.schedule(
    'flow-thread-items-expire',
    '7 2 * * *',
    $cron$ select private.expire_removed_thread_items(); $cron$
  );

  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice 'flow-thread-files-purge skipped: pg_net is missing';
    return;
  end if;
  begin
    execute $sql$
      select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1
    $sql$ into secret;
  exception
    when undefined_table or invalid_schema_name then
      secret := null;
  end;
  if secret is null or btrim(secret) = '' or private.function_url('mercury-sync') is null then
    raise notice 'flow-thread-files-purge skipped: cron_secret or flow_sync_url is missing';
    return;
  end if;

  perform cron.schedule(
    'flow-thread-files-purge',
    '23 * * * *',
    $cron$
      select net.http_post(
        url := private.function_url('mercury-sync'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-flow-cron', (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'cron_secret'
            limit 1
          )
        ),
        body := '{"kind":"purge-files"}'::jsonb
      )
      where exists (select 1 from storage.objects o where o.bucket_id = 'transaction-files');
    $cron$
  );
end;
$function$;

create or replace function private.schedule_jev_tag()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice 'flow-jev-tag skipped: pg_cron or pg_net is missing';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-jev-tag') then
    perform cron.unschedule('flow-jev-tag');
  end if;

  begin
    execute $sql$
      select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1
    $sql$ into secret;
  exception
    when undefined_table or invalid_schema_name then
      secret := null;
  end;

  if secret is null or btrim(secret) = '' or private.function_url('jev-tag') is null then
    raise notice 'flow-jev-tag skipped: cron_secret or flow_sync_url is missing';
    return;
  end if;

  perform cron.schedule(
    'flow-jev-tag',
    '*/5 * * * *',
    $cron$
      select net.http_post(
        url := private.function_url('jev-tag'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-flow-cron', (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'cron_secret'
            limit 1
          )
        ),
        body := '{}'::jsonb
      )
      where private.jev_has_work();
    $cron$
  );
end;
$function$;

create or replace function private.schedule_treasury_yields()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret text;
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
    or not exists (select 1 from pg_extension where extname = 'pg_net')
  then
    raise notice 'flow-treasury-yields skipped: pg_cron or pg_net is missing';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-treasury-yields') then
    perform cron.unschedule('flow-treasury-yields');
  end if;
  begin
    execute $sql$
      select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1
    $sql$ into secret;
  exception
    when undefined_table or invalid_schema_name then
      secret := null;
  end;
  if secret is null or btrim(secret) = '' or private.function_url('mercury-sync') is null then
    raise notice 'flow-treasury-yields skipped: cron_secret or flow_sync_url is missing';
    return;
  end if;

  perform cron.schedule(
    'flow-treasury-yields',
    '41 */4 * * *',
    $cron$
      select net.http_post(
        url := private.function_url('mercury-sync'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-flow-cron', (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'cron_secret'
            limit 1
          )
        ),
        body := '{"kind":"treasury-yields"}'::jsonb
      )
      where exists (select 1 from public.member_reports);
    $cron$
  );
end;
$function$;

create or replace function public.refresh_treasury_yields()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  cid uuid;
  last timestamptz;
  secret text;
  url text;
begin
  cid := private.current_company_id();
  if cid is null then
    if private.readable_company_id() is not null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    raise exception 'no company';
  end if;
  select r.requested_at into last from private.treasury_refresh r where r.id for update;
  if last is not null and last > now() - interval '5 minutes' then
    return jsonb_build_object('requested', false, 'reason', 'recent', 'requested_at', last);
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return jsonb_build_object('requested', false, 'reason', 'unavailable');
  end if;
  begin
    execute $sql$ select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1 $sql$ into secret;
  exception
    when undefined_table or invalid_schema_name then
      secret := null;
  end;
  url := private.function_url('mercury-sync');
  if secret is null or btrim(secret) = '' or url is null then
    return jsonb_build_object('requested', false, 'reason', 'unavailable');
  end if;
  execute $sql$
    select net.http_post(
      url := $1,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-flow-cron', $2),
      body := '{"kind":"treasury-yields"}'::jsonb
    )
  $sql$ using url, secret;
  insert into private.treasury_refresh as r (id, requested_at) values (true, now())
  on conflict (id) do update set requested_at = excluded.requested_at;
  return jsonb_build_object('requested', true, 'requested_at', now());
end;
$function$;

-- The jobs again, with the new commands (each skips with a notice where its extension or secret is
-- missing, as in a local stack).
do $jobs$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform private.schedule_connector_jobs();
  perform private.schedule_push_evening();
  perform private.schedule_push_kind('new');
  perform private.schedule_push_kind('weekly');
  perform private.schedule_thread_purge();
  perform private.schedule_jev_tag();
  perform private.schedule_treasury_yields();
  perform set_config('request.jwt.claim.role', '', true);
end
$jobs$;

drop function pg_temp.anchor_count(text, text);

commit;
