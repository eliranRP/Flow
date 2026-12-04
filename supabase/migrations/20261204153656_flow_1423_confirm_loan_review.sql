-- FLOW-1423. The loan page's check card can confirm the loan's flagged payments as correct, on the server, and the
-- MCP can too.
--
-- FLOW-1419 (#1392, decision 0279) took "הפרטים נכונים" off the card because it only hid the card on one device. The
-- owner picked a real server action on 2026-12-04, and on the same day: show it only when it can clear something.
-- public.clear_loan_split_review(uuid) clears one line's flag, but 20261019135347_privilege_hardening.sql revoked it
-- from authenticated as one of 11 definer RPCs that no client called (decision 0193): hygiene, not a safety finding.
-- Its checks stay the ones that matter here, and it stays revoked: the loan-level calls below run it per line.
--
-- 1. private.confirm_loan_review(p_loan_id, p_dry_run) -> {loan_id, flagged, confirmed, left, lines}:
--    - Who: an owner or an editor of the active company (private.current_company_id). A viewer gets 42501 "forbidden"
--      (as save_loan_split); no active company is "no company".
--    - Which loan: one of that company's. Another company's id, or one that is gone, is 42501 "forbidden". The loan
--      row is locked first (for no key update, as the parts check locks it), so two taps or two devices run one after
--      the other.
--    - Which lines: the loan's lines with flagged parts that loan_balances.flagged_parts counts (not removed, not
--      void), by date ("flagged"). Each is cleared through clear_loan_split_review, so each passes the same checks as
--      one line: the company's part, the books-closed lock (private.books_closed_check in set_loan_parts_review), the
--      closed loan, and the loan rules (the parts add up to the line, its currency, the balance).
--    - The books-closed lock refuses the whole call ("the books are closed through YYYY-MM-DD"), as every bulk action
--      that reaches a closed line does (20261111080447_books_closed_lock.sql): nothing is cleared.
--    - A line whose parts no longer pass the loan rules (23514: a re-sync changed its amount or currency, its
--      principal would pass the loan's, or it is dated after the loan closed) keeps its flag and is counted in
--      "left"; the others are cleared ("confirmed"; "lines" names each with its parts). Those parts are not correct,
--      so only an edit (save_loan_split) can clear them.
--    - A dry run clears the same way in a subtransaction and rolls it back, so its counts are the write's.
-- 2. public.confirm_loan_split_review(p_loan_id) -> {loan_id, confirmed, left}: the app's write. Nothing to clear (a
--    second device, a second tap) returns confirmed 0 and left 0.
-- 3. public.loan_split_review_clearable(p_loan_id) -> {loan_id, flagged, clearable}: the app's read, the dry run.
--    The loan page shows "הפרטים נכונים" only when clearable > 0, and its sheet names only those payments. Books closed
--    over a flagged line answer clearable 0, since the write would refuse the whole call.
-- 4. MCP confirm_loan_review (mcp_confirm_loan_split_review): the idempotency key and the write gate. A write that
--    cleared lines is kept in mcp_writes as kind loan_review (the loan, and the lines with their parts); undo kind
--    loan_review with the write's id flags those lines again (private.set_loan_parts_review(company, line, true)),
--    a conflict once any of them is gone, flagged again, or has other parts since.
--
-- The app has no undo: only the server's own checks set the flag (the sync and the restore triggers), and a person
-- never can, so the app asks first (DESIGN-RULES FLOW-601). The MCP undo is the agent's own write going back.
--
-- Grants: authenticated executes the three public functions (the app, and flow-mcp with the caller's token); not
-- anon, and not service_role. clear_loan_split_review keeps its grants (none for a client). mcp_writes' constraints
-- and mcp_undo are patched in place from their live definitions; each anchor must appear exactly once, or the
-- migration aborts. supabase/tests/database/flow_1423_confirm_loan_review.test.sql and
-- flow_1423_mcp_confirm_loan_review.test.sql check it.

begin;

set local lock_timeout = '5s';

-- 1. The worker.
create function private.confirm_loan_review(p_loan_id uuid, p_dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
  line record;
  flagged integer := 0;
  confirmed integer := 0;
  left_flagged integer := 0;
  lines jsonb := '[]'::jsonb;
begin
  cid := private.current_company_id();
  if cid is null then
    if exists (select 1 where private.is_read_only()) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    raise exception 'no company';
  end if;

  perform 1 from public.loans l where l.id = p_loan_id and l.company_id = cid for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  begin
    for line in
      select s.transaction_id,
        jsonb_agg(jsonb_build_array(s.part, s.amount_minor, s.category_id)
          order by s.part, s.amount_minor, s.category_id) as parts
      from private.loan_parts s
      join public.transactions t on t.company_id = s.company_id and t.id = s.transaction_id
      where s.company_id = cid and s.loan_id = p_loan_id
        and t.removed_at is null and t.line_status is distinct from 'void'::public.line_status
      group by s.transaction_id, t.doc_date
      having bool_or(s.needs_review)
      order by t.doc_date, s.transaction_id
    loop
      flagged := flagged + 1;
      begin
        perform public.clear_loan_split_review(line.transaction_id);
        confirmed := confirmed + 1;
        lines := lines || jsonb_build_object('transaction_id', line.transaction_id, 'parts', line.parts);
      exception when check_violation then
        -- The loan rules refuse this line's parts as they stand: it keeps its flag for an edit.
        left_flagged := left_flagged + 1;
      end;
    end loop;
    if p_dry_run then
      raise exception 'dry run' using errcode = 'F1423';
    end if;
  exception when sqlstate 'F1423' then
    -- The dry run's clears roll back; the counts (plpgsql variables) stay.
    null;
  end;

  return jsonb_build_object('loan_id', p_loan_id, 'flagged', flagged, 'confirmed', confirmed,
    'left', left_flagged, 'lines', lines);
end;
$$;

revoke all on function private.confirm_loan_review(uuid, boolean) from public, anon, authenticated, service_role;

-- 2. The app's write.
create function public.confirm_loan_split_review(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  result := private.confirm_loan_review(p_loan_id, false);
  return jsonb_build_object('loan_id', p_loan_id, 'confirmed', result->'confirmed', 'left', result->'left');
end;
$$;

revoke all on function public.confirm_loan_split_review(uuid) from public, anon, authenticated, service_role;
grant execute on function public.confirm_loan_split_review(uuid) to authenticated;

comment on function public.confirm_loan_split_review(uuid) is
  'FLOW-1423. Confirms the caller''s loan''s flagged payments as correct: clears each line through '
  'clear_loan_split_review (the books-closed lock refuses the whole call; a line the loan rules refuse keeps its '
  'flag). Returns {loan_id, confirmed, left}.';

-- 3. The app's read: how many of the flagged payments the write would clear.
create function public.loan_split_review_clearable(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  begin
    result := private.confirm_loan_review(p_loan_id, true);
  exception when raise_exception then
    if sqlerrm not like 'the books are closed through %' then
      raise;
    end if;
    -- The write would refuse the whole call: nothing is clearable.
    result := jsonb_build_object('flagged', null, 'confirmed', 0);
  end;
  return jsonb_build_object('loan_id', p_loan_id, 'flagged', result->'flagged', 'clearable', result->'confirmed');
end;
$$;

revoke all on function public.loan_split_review_clearable(uuid) from public, anon, authenticated, service_role;
grant execute on function public.loan_split_review_clearable(uuid) to authenticated;

comment on function public.loan_split_review_clearable(uuid) is
  'FLOW-1423. How many of the caller''s loan''s flagged payments confirm_loan_split_review would clear (a dry run, '
  'rolled back): {loan_id, flagged, clearable}; clearable 0 when the books are closed over a flagged line.';

-- 4. MCP confirm_loan_review.
create function public.mcp_confirm_loan_split_review(p_idempotency_key text, p_loan_id uuid)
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
  result jsonb;
  response jsonb;
  write_id uuid;
begin
  if p_idempotency_key is null
    or char_length(p_idempotency_key) < 1
    or char_length(p_idempotency_key) > 128
    or p_loan_id is null
  then
    return private.mcp_error('validation', 'validation');
  end if;

  gate := private.mcp_require_writer();
  if gate->>'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate->>'token_id')::uuid;
  hash := 'loan_review|' || p_loan_id::text;
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior->>'state' = 'replay' then
    return prior->'response';
  end if;
  if prior->>'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  begin
    result := private.confirm_loan_review(p_loan_id, false);
    -- Only a write that cleared lines has something to undo. clock_timestamp, so two writes in one transaction
    -- still undo newest first.
    if (result->>'confirmed')::integer > 0 then
      insert into private.mcp_writes (token_id, user_id, loan_id, kind, prior, created_at)
      values (token, auth.uid(), p_loan_id, 'loan_review', jsonb_build_object('lines', result->'lines'),
        clock_timestamp())
      returning id into write_id;
    end if;
    response := jsonb_build_object(
      'ok', true,
      'data', jsonb_build_object(
        'loan_id', p_loan_id,
        'confirmed', result->'confirmed',
        'left', result->'left',
        'transaction_ids', coalesce(
          (select jsonb_agg(l->'transaction_id') from jsonb_array_elements(result->'lines') l), '[]'::jsonb),
        'undo_kind', case when write_id is null then null else 'loan_review' end,
        'id', write_id
      )
    );
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      if sqlerrm = 'forbidden' then
        response := private.mcp_error('not_found', 'not found');
      else
        response := private.mcp_refused(sqlerrm);
      end if;
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

revoke all on function public.mcp_confirm_loan_split_review(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mcp_confirm_loan_split_review(text, uuid) to authenticated;

-- The undo of one write: any line gone, flagged again, or with other parts since is a conflict, and nothing changes;
-- else every line the write cleared is flagged again (the books-closed lock applies, as to any person's write).
create function private.undo_loan_review(p_company uuid, p_write private.mcp_writes)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  line jsonb;
  cur jsonb;
begin
  perform 1 from public.loans l where l.id = p_write.loan_id and l.company_id = p_company for no key update;
  if not found then
    return private.mcp_error('not_found', 'not found');
  end if;

  for line in select * from jsonb_array_elements(p_write.prior->'lines') loop
    -- No row (gone, void, or flagged again) reads as null, which never matches the parts kept.
    select jsonb_agg(jsonb_build_array(s.part, s.amount_minor, s.category_id)
        order by s.part, s.amount_minor, s.category_id)
    into cur
    from private.loan_parts s
    join public.transactions t on t.company_id = s.company_id and t.id = s.transaction_id
    where s.company_id = p_company and s.loan_id = p_write.loan_id
      and s.transaction_id = (line->>'transaction_id')::uuid
      and t.removed_at is null and t.line_status is distinct from 'void'::public.line_status
    having not bool_or(s.needs_review);
    if cur is distinct from line->'parts' then
      return private.mcp_error('conflict', 'conflict');
    end if;
  end loop;

  begin
    for line in select * from jsonb_array_elements(p_write.prior->'lines') loop
      perform private.set_loan_parts_review(p_company, (line->>'transaction_id')::uuid, true);
    end loop;
  exception when raise_exception then
    -- A line is in a closed period now: every line keeps its state.
    if sqlerrm not like 'the books are closed through %' then
      raise;
    end if;
    return private.mcp_refused(sqlerrm);
  end;
  update private.mcp_writes set undone_at = clock_timestamp() where id = p_write.id and undone_at is null;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('kind', p_write.kind, 'id', p_write.id));
end;
$$;

revoke all on function private.undo_loan_review(uuid, private.mcp_writes) from public, anon, authenticated, service_role;

-- 20261201090406_flow_1384_remove_sumit.sql leaves a pg_temp.anchor_count in the session when the migrations run in
-- one session: replace it, then drop it.
create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$
  select (length(p_def) - length(replace(p_def, p_anchor, ''))) / nullif(length(p_anchor), 0);
$$;

-- The undo log takes the kind loan_review.
do $kinds$
declare
  def text;
begin
  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_kind_check');
  if pg_temp.anchor_count(def, ']))') <> 1 then
    raise exception 'mcp_writes_kind_check is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_kind_check';
  execute 'alter table private.mcp_writes add constraint mcp_writes_kind_check '
    || replace(def, ']))', $n$, 'loan_review'::text]))$n$);

  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_target');
  if right(def, 1) <> ')' then
    raise exception 'mcp_writes_target is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_target';
  execute 'alter table private.mcp_writes add constraint mcp_writes_target '
    || left(def, length(def) - 1)
    || $n$ OR ((kind = 'loan_review'::text) AND (loan_id IS NOT NULL) AND (jsonb_typeof(prior -> 'lines'::text) = 'array'::text)))$n$;
end
$kinds$;

-- mcp_undo takes loan_review, found by the write's id.
do $undo$
declare
  def text;
  a_kinds constant text := $a$p_kind not in ($a$;
  a_lookup constant text := $a$(p_kind = 'supplier_category' and w.kind = 'supplier_category' and w.transaction_id = p_id)$a$;
  a_branch constant text := $a$    elsif p_kind = 'supplier_category' then$a$;
begin
  def := pg_get_functiondef('public.mcp_undo(text,text,uuid)'::regprocedure);
  if pg_temp.anchor_count(def, a_kinds) <> 1 or pg_temp.anchor_count(def, a_lookup) <> 1
    or pg_temp.anchor_count(def, a_branch) <> 1 then
    raise exception 'mcp_undo is not the expected definition';
  end if;
  def := replace(def, a_kinds, $n$p_kind not in ('loan_review', $n$);
  def := replace(def, a_lookup, a_lookup || $n$
        or (p_kind = 'loan_review' and w.kind = 'loan_review' and w.id = p_id)$n$);
  def := replace(def, a_branch, $n$    elsif p_kind = 'loan_review' then
      -- FLOW-1423: the lines the write cleared are flagged again while they read as the write left them.
      response := private.undo_loan_review(cid, rec);
$n$ || a_branch);
  execute def;
end
$undo$;

drop function pg_temp.anchor_count(text, text);

commit;
