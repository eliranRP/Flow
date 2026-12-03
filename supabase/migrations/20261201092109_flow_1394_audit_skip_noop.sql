-- FLOW-1394 (decision 0272; the owner's pick, 2026-12-03: "Skip no-op sync rows"). The audit trail stops
-- logging the bank sync's bookkeeping that changes nothing.
--
-- Since FLOW-1383, 86% of the audit rows on production were not changes:
--
--  1. Each Mercury run stamps provider_meta.checked_at on about 100 lines it looked at and did not
--     change. The trigger logged each as an update holding the whole old and new provider_meta (about
--     674 bytes). An update whose only difference is provider_meta.checked_at is now not logged (the
--     updated_at column was already exempt). Any other change is logged exactly as before, with both
--     values: another provider_meta key, or any column, with checked_at changing as well or not.
--  2. A complete run deleted every skip of its connection and inserted them again (about 93 deletes and
--     93 inserts a run, all logged). The delete now removes only the skips the run no longer reports,
--     and the insert (which already ignored a skip that is there) writes only the new ones. So an
--     unchanged skip is neither deleted nor inserted and logs nothing; a new skip and a gone skip are
--     logged once each. The skips, the counts and the return value are unchanged. One difference: an
--     unchanged skip keeps its first skipped_at instead of the last run's time; nothing reads it (the
--     status reads only the count), and the first time is the more truthful one.
--  3. legs_audit called the trigger function for every leg and built to_jsonb of the row before it
--     decided not to log it: only a split part or a loan leg is logged. The trigger is now three
--     (insert, update, delete) with a WHEN clause on the same test, so a derived leg (bank, VAT, a
--     whole-line item: rebuilt on every posting) never calls the function. The function keeps its own
--     check, so the logged rows are the same.
--  4. audit_log_actor_idx is dropped: nothing reads the log by actor_id (get_audit_log filters by entity,
--     row, actor kind, action and dates, and reads the name by id), and the migration of FLOW-1383 had
--     already dropped the foreign key it served. It cost one index write per audit row.
--
-- The hash chain (private.audit_seal, private.audit_verify) and the rows already logged are not touched.
-- private.audit_row and upsert_connector_lines are patched in place from their live definitions, so
-- their signatures, security, search_path and grants stay as they are. Each anchor must appear exactly
-- once, or the migration aborts.

begin;

set local lock_timeout = '5s';

create function pg_temp.patch(p_fn text, p_anchor text, p_with text, p_times integer default 1)
returns void
language plpgsql
as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
  found integer := (char_length(def) - char_length(replace(def, p_anchor, ''))) / char_length(p_anchor);
begin
  if found <> p_times then
    raise exception '% is not the expected definition (% of %)', p_fn, found, p_times;
  end if;
  execute replace(def, p_anchor, p_with);
end;
$$;

-- 1. A transactions update that only moves provider_meta.checked_at is not a change.
select pg_temp.patch('private.audit_row()',
  $a$    if nv is null then
      return null;
    end if;$a$,
  $n$    if nv is null then
      return null;
    end if;
    -- FLOW-1394: the sync stamps provider_meta.checked_at on every line it looked at. When that stamp
    -- is the whole difference, nothing changed. Anything else (another provider_meta key, another
    -- column) is logged as it was, with the whole provider_meta before and after.
    if tg_table_name = 'transactions'
      and nv - 'provider_meta' = '{}'::jsonb
      and jsonb_typeof(ov -> 'provider_meta') = 'object'
      and jsonb_typeof(nv -> 'provider_meta') = 'object'
      and (ov -> 'provider_meta') - 'checked_at' = (nv -> 'provider_meta') - 'checked_at'
    then
      return null;
    end if;$n$);

-- 2. The skip list: delete only the skips this run no longer reports.
select pg_temp.patch('public.upsert_connector_lines(uuid,public.connector_provider,jsonb,text,text,smallint)',
  $a$      delete from public.connector_skips s
      where s.company_id = p_company
        and s.provider = p_provider
        and (p_slot is null or s.slot = p_slot);$a$,
  $n$      -- FLOW-1394: a skip this run reports again stays as it is (nothing to write, nothing to log).
      with incoming as (
        select nullif(left(item->>'external_id', 128), '') as external_id,
               left(item->>'reason', 64) as reason
        from jsonb_array_elements(p_lines->'skips') as item
        where jsonb_typeof(item) = 'object'
      )
      delete from public.connector_skips s
      where s.company_id = p_company
        and s.provider = p_provider
        and (p_slot is null or s.slot = p_slot)
        and not exists (
          select 1
          from incoming x
          where coalesce(x.reason, '') <> ''
            and s.external_id is not distinct from x.external_id
            and s.reason = x.reason
            and s.slot = coalesce(p_slot, 1::smallint)
        );$n$);

drop function pg_temp.patch(text, text, text, integer);

-- 3. legs: the trigger runs only for a leg that is logged (a split part or a loan leg).
drop trigger legs_audit on public.legs;
create trigger legs_audit_insert
  after insert on public.legs
  for each row
  when (new.split_part or new.loan_id is not null)
  execute function private.audit_row('id', 'parts');
create trigger legs_audit_update
  after update on public.legs
  for each row
  when (old.split_part or new.split_part or old.loan_id is not null or new.loan_id is not null)
  execute function private.audit_row('id', 'parts');
create trigger legs_audit_delete
  after delete on public.legs
  for each row
  when (old.split_part or old.loan_id is not null)
  execute function private.audit_row('id', 'parts');

-- 4. Nothing reads the log by actor_id.
drop index public.audit_log_actor_idx;

commit;
