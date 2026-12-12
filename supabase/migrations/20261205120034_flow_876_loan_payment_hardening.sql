-- FLOW-876 (the weekly security scan, 2026-12-12): the FLOW-1435 loan payment changes, hardened.
--
-- 1. The app's save_loan_payment_change and delete_loan_payment_change lock the loan (for no key update) before they
--    touch the change, the order mcp_set_loan_payment and its undo take (0121), so the two never wait on each other.
-- 2. The undo of a set_loan_payment write is refused (conflict) while a later write of that kind on the same loan and
--    date is not undone: undo the later one first.
-- 3. mcp_set_loan_payment takes p_principal_interest_minor, the principal and interest the tool read for the first
--    schedule row on or after the date when it derived or checked a payment; under the loan's lock it must still be the
--    stored row's, else conflict (not stored, so a retry with the same key reads again). The five-argument form goes.
-- 4. jev_prefill_loan: the escrow part's scheduled figure must be the stored schedule row's for the line's date
--    (scheduleRowForDate, packages/shared/src/loan-split.ts), read under the loan's lock; else nothing is written.
-- 5. A loan takes at most 120 payment changes. recurring_amount_changes returns at most 501 changes (largest difference
--    first); flow-mcp shows 500 and has_more.
-- supabase/tests/database/flow_876_loan_payment_hardening.test.sql and flow_876_loan_payment_lock.test.sql check it.

begin;

set local lock_timeout = '5s';

create or replace function pg_temp.patch(p_fn text, p_from text[], p_to text[])
returns void
language plpgsql
as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
  i integer;
begin
  for i in 1 .. cardinality(p_from) loop
    if (length(def) - length(replace(def, p_from[i], ''))) / length(p_from[i]) <> 1 then
      raise exception '% is not the expected definition (anchor %)', p_fn, i;
    end if;
    def := replace(def, p_from[i], p_to[i]);
  end loop;
  execute def;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. The app's writes: the loan first.
-- ---------------------------------------------------------------------------
create or replace function public.save_loan_payment_change(
  p_loan_id uuid,
  p_effective_date date,
  p_escrow_minor bigint,
  p_note text default null,
  p_change_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid := private.current_company_id();
  rid uuid;
  v_note text := nullif(btrim(p_note), '');
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- FLOW-876: the loan first, as every loan write does (0121), then the change.
  perform 1 from public.loans l where l.id = p_loan_id and l.company_id = cid for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_change_id is not null then
    update public.loan_payment_changes c
    set effective_date = p_effective_date, escrow_minor = p_escrow_minor, note = v_note
    where c.id = p_change_id and c.loan_id = p_loan_id and c.company_id = cid
    returning c.id into rid;
    if rid is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return rid;
  end if;
  insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor, note)
  values (cid, p_loan_id, p_effective_date, p_escrow_minor, v_note)
  on conflict (loan_id, effective_date) do update
    set escrow_minor = excluded.escrow_minor, note = excluded.note
  returning id into rid;
  return rid;
end;
$$;

revoke all on function public.save_loan_payment_change(uuid, date, bigint, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_loan_payment_change(uuid, date, bigint, text, uuid) to authenticated;

create or replace function public.delete_loan_payment_change(p_change_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid := private.current_company_id();
  v_loan uuid;
  rid uuid;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- FLOW-876: the change's loan, read without a lock; the loan is locked first, then the change deleted (0121).
  select c.loan_id into v_loan from public.loan_payment_changes c where c.id = p_change_id and c.company_id = cid;
  if v_loan is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform 1 from public.loans l where l.id = v_loan and l.company_id = cid for no key update;
  delete from public.loan_payment_changes c
  where c.id = p_change_id and c.company_id = cid and c.loan_id = v_loan
  returning c.id into rid;
  if rid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return rid;
end;
$$;

revoke all on function public.delete_loan_payment_change(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_loan_payment_change(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The undo: not while a later write on the same loan and date stands.
-- ---------------------------------------------------------------------------
create index mcp_writes_loan_payment_open_idx on private.mcp_writes (loan_id, created_at)
  where kind = 'loan_payment' and undone_at is null;

select pg_temp.patch('private.undo_loan_payment(uuid,private.mcp_writes)',
  array[$a$  if cur is distinct from (case when jsonb_typeof(p_write.prior->'written') = 'object' then p_write.prior->'written' end) then
    return private.mcp_error('conflict', 'conflict');
  end if;$a$],
  array[$n$  if cur is distinct from (case when jsonb_typeof(p_write.prior->'written') = 'object' then p_write.prior->'written' end) then
    return private.mcp_error('conflict', 'conflict');
  end if;
  -- FLOW-876: a later write on this loan and date, not undone, is undone first.
  if exists (
    select 1 from private.mcp_writes w
    where w.kind = 'loan_payment' and w.undone_at is null
      and w.loan_id = p_write.loan_id
      and w.id <> p_write.id
      and w.created_at > p_write.created_at
      and w.prior->>'effective_date' = p_write.prior->>'effective_date'
  ) then
    return private.mcp_error('conflict', 'conflict');
  end if;$n$]);

-- ---------------------------------------------------------------------------
-- 3. mcp_set_loan_payment: the principal and interest the tool read, checked under the lock.
-- ---------------------------------------------------------------------------
drop function public.mcp_set_loan_payment(text, uuid, date, bigint, text);

create function public.mcp_set_loan_payment(
  p_idempotency_key text,
  p_loan_id uuid,
  p_effective_date date,
  p_escrow_minor bigint,
  p_note text default null,
  p_principal_interest_minor bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gate jsonb;
  token uuid;
  hash text;
  prior jsonb;
  cid uuid;
  response jsonb;
  cur record;
  change_id uuid;
  write_id uuid;
  due_pi bigint;
  v_note text := nullif(btrim(p_note), '');
begin
  if p_idempotency_key is null
    or char_length(p_idempotency_key) < 1
    or char_length(p_idempotency_key) > 128
    or p_loan_id is null
    or p_effective_date is null
    or (p_escrow_minor is not null and (p_escrow_minor < 0 or p_escrow_minor > 9007199254740991))
    or char_length(v_note) > 200
    or (p_escrow_minor is null and v_note is not null)
    or (p_principal_interest_minor is not null and (p_escrow_minor is null or p_principal_interest_minor < 0))
  then
    return private.mcp_error('validation', 'validation');
  end if;

  gate := private.mcp_require_writer();
  if gate->>'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate->>'token_id')::uuid;
  hash := 'loan_payment|' || p_loan_id::text || '|' || p_effective_date::text || '|'
    || coalesce(p_escrow_minor::text, 'null') || '|' || coalesce(v_note, '')
    || coalesce('|' || p_principal_interest_minor::text, '');
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior->>'state' = 'replay' then
    return prior->'response';
  end if;
  if prior->>'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  cid := private.current_company_id();
  response := private.mcp_error('refused', 'The write was refused.');
  begin
    -- The loan first, as every loan write does (0121).
    perform 1 from public.loans l where l.id = p_loan_id and l.company_id = cid for no key update;
    if not found then
      response := private.mcp_refused('loan not found');
    else
      -- FLOW-876: the payment the tool derived or checked stands only on the principal and interest it read. A later
      -- rate or terms write rebuilt the schedule: conflict, not stored, so the same key reads again.
      if p_principal_interest_minor is not null then
        select s.interest_minor + s.principal_minor into due_pi
        from public.loan_schedule_rows s
        where s.loan_id = p_loan_id and s.company_id = cid and s.due_date >= p_effective_date
        order by s.due_date
        limit 1;
        if due_pi is distinct from p_principal_interest_minor then
          return private.mcp_error('conflict', 'the principal and interest due changed: read the loan again');
        end if;
      end if;

      select c.id, c.escrow_minor, c.note into cur
      from public.loan_payment_changes c
      where c.loan_id = p_loan_id and c.effective_date = p_effective_date
      for update;

      if not found and p_escrow_minor is null then
        response := private.mcp_refused('payment change not found');
      else
        if not found then
          insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor, note)
          values (cid, p_loan_id, p_effective_date, p_escrow_minor, v_note)
          returning id into change_id;
        elsif p_escrow_minor is null then
          change_id := cur.id;
          delete from public.loan_payment_changes where id = cur.id;
        else
          change_id := cur.id;
          update public.loan_payment_changes set escrow_minor = p_escrow_minor, note = v_note
          where id = cur.id;
        end if;

        -- clock_timestamp, so two writes in one transaction still undo newest first.
        insert into private.mcp_writes (token_id, user_id, kind, loan_id, prior, created_at)
        values (
          token, auth.uid(), 'loan_payment', p_loan_id,
          jsonb_build_object(
            'change_id', change_id,
            'effective_date', p_effective_date,
            'before', case when cur.id is null then null
              else jsonb_build_object('escrow_minor', cur.escrow_minor, 'note', cur.note) end,
            'written', case when p_escrow_minor is null then null
              else jsonb_build_object('escrow_minor', p_escrow_minor, 'note', v_note) end
          ),
          clock_timestamp()
        )
        returning id into write_id;

        response := jsonb_build_object(
          'ok', true,
          'data', jsonb_build_object(
            'id', write_id,
            'change_id', change_id,
            'loan_id', p_loan_id,
            'effective_date', p_effective_date,
            'escrow_minor', p_escrow_minor,
            'note', v_note,
            'previous_escrow_minor', cur.escrow_minor,
            'undo_kind', 'loan_payment'
          )
        );
      end if;
    end if;
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when check_violation then
      -- FLOW-876: a constraint refusal (the cap, the loan's start) is not stored, so the same key can write once the
      -- loan changes.
      return private.mcp_refused(sqlerrm);
    when others then
      response := private.mcp_refused(sqlerrm);
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

revoke all on function public.mcp_set_loan_payment(text, uuid, date, bigint, text, bigint) from public, anon, authenticated, service_role;
grant execute on function public.mcp_set_loan_payment(text, uuid, date, bigint, text, bigint) to authenticated;

comment on function public.mcp_set_loan_payment(text, uuid, date, bigint, text, bigint) is
  'FLOW-1435. MCP set_loan_payment: from p_effective_date on, the loan''s escrow is p_escrow_minor (null removes the change on that date). Undo kind loan_payment, by the write''s id. FLOW-876: p_principal_interest_minor, when given, must be the stored principal and interest of the first row on or after the date, read under the loan''s lock, else conflict.';

-- ---------------------------------------------------------------------------
-- 4. Jev's loan fill: the escrow due on the line's date, under the loan's lock.
-- ---------------------------------------------------------------------------
-- The stored schedule row a payment dated p_date takes, as scheduleRowForDate picks it: the row due that day, else the
-- first due in that month, else the latest due before it. Its escrow, or null when there is none.
create function private.loan_schedule_escrow_for_date(p_company uuid, p_loan uuid, p_date date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select s.escrow_minor from public.loan_schedule_rows s
     where s.company_id = p_company and s.loan_id = p_loan and s.due_date = p_date
     order by s.period limit 1),
    (select s.escrow_minor from public.loan_schedule_rows s
     where s.company_id = p_company and s.loan_id = p_loan
       and date_trunc('month', s.due_date) = date_trunc('month', p_date)
     order by s.period limit 1),
    (select s.escrow_minor from public.loan_schedule_rows s
     where s.company_id = p_company and s.loan_id = p_loan and s.due_date <= p_date
     order by s.period desc limit 1)
  );
$$;

revoke all on function private.loan_schedule_escrow_for_date(uuid, uuid, date) from public, anon, authenticated, service_role;

select pg_temp.patch('public.jev_prefill_loan(uuid,uuid,uuid,jsonb,text,numeric)',
  array[$a$  written jsonb;$a$, $a$    written := private.loan_split_write(p_company, p_transaction, p_loan, p_parts, false);$a$],
  array[$n$  written jsonb;
  due_escrow bigint;$n$, $n$    written := private.loan_split_write(p_company, p_transaction, p_loan, p_parts, false);
    -- FLOW-876: the job computed the parts from the loan's escrow changes as it read them; a change written since
    -- moved the escrow due on the line's date. The loan is locked above, so the stored schedule is current. A loan
    -- with no stored row for the date (closed, its history) is left as the split's own checks leave it. The raise
    -- takes the write back with it.
    due_escrow := private.loan_schedule_escrow_for_date(p_company, p_loan, line.doc_date);
    if due_escrow is not null and (
      select e->'scheduled_minor' from jsonb_array_elements(p_parts) e where e->>'part' = 'escrow' limit 1
    ) is distinct from to_jsonb(due_escrow) then
      raise exception 'schedule changed';
    end if;$n$]);

revoke all on function public.jev_prefill_loan(uuid, uuid, uuid, jsonb, text, numeric) from public, anon, authenticated;
grant execute on function public.jev_prefill_loan(uuid, uuid, uuid, jsonb, text, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- 5. The caps.
-- ---------------------------------------------------------------------------
-- At most 120 changes a loan (ten years of monthly ones); a write on a date that already has one replaces it.
select pg_temp.patch('private.loan_payment_changes_check()',
  array[$a$  return new;$a$],
  array[$n$  -- FLOW-876: the loan is locked above, so two writes count one after the other.
  if (
    select count(*) from public.loan_payment_changes c
    where c.loan_id = new.loan_id and c.effective_date <> new.effective_date
      and (tg_op = 'INSERT' or c.id <> new.id)
  ) >= 120 then
    raise exception 'too many payment changes' using errcode = '23514';
  end if;
  return new;$n$]);

select pg_temp.patch('private.mcp_refused(text)',
  array[$a$        'a demand loan has no escrow',
$a$],
  array[$n$        'a demand loan has no escrow',
        'too many payment changes',
$n$]);

-- At most 501 changes, the largest differences: flow-mcp lists 500 and says has_more past them.
select pg_temp.patch('public.recurring_amount_changes(date)',
  array[$a$            and x.alert_key = r.this_month_transaction_id::text
        )
    ),$a$],
  array[$n$            and x.alert_key = r.this_month_transaction_id::text
        )
      -- FLOW-876: a cap.
      order by abs(abs(r.this_month_minor) - abs(r.typical_amount_minor)) desc, r.direction = 'income', r.party_id,
        r.this_month_transaction_id
      limit 501
    ),$n$]);

drop function pg_temp.patch(text, text[], text[]);

commit;
