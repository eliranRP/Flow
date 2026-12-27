-- FLOW-1447: an escrow answer on the amount-changes screen is one request.
--
-- runAmountUpdate read the loan's escrow change on the date (loan_payment_changes, through RLS), then called
-- save_loan_payment_change with that change's id, so the answer was two requests. recurring_amount_changes does not
-- carry the change's id, and flow-mcp's answer must not change, so the write finds the change itself.
--
-- public.answer_loan_escrow_change(loan, date, escrow, note) does, under the loan's lock (as save_loan_payment_change
-- does, 0121 and FLOW-876), what the old read and write did: the escrow change on that date is changed (the same
-- update the write made, by its id), or added (the same insert ... on conflict the write made). It returns the change's
-- id and the change it replaced, read under the same lock: { "change_id": uuid, "before": { "effective_date",
-- "escrow_minor", "note" } | null }. Errors are the old ones: 42501 for a loan of another company or none, 23514 from
-- the loan_payment_changes check (a demand loan, a date before the loan's start, the cap).
--
-- save_loan_payment_change stays: the loan page and the undo use it. supabase/tests/database/flow_1447_escrow_answer.test.sql
-- checks the new function's effects against the old read and write, and the grants; privilege_guards lists it.

begin;

set local lock_timeout = '5s';

create function public.answer_loan_escrow_change(
  p_loan_id uuid,
  p_effective_date date,
  p_escrow_minor bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid := private.current_company_id();
  v_note text := nullif(btrim(p_note), '');
  prior record;
  rid uuid;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- The loan first, as every loan write does (0121): the change on the date is read and written under its lock.
  perform 1 from public.loans l where l.id = p_loan_id and l.company_id = cid for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select c.id, c.effective_date, c.escrow_minor, c.note into prior
  from public.loan_payment_changes c
  where c.loan_id = p_loan_id and c.company_id = cid and c.effective_date = p_effective_date
  for update;

  if prior.id is not null then
    update public.loan_payment_changes c
    set effective_date = p_effective_date, escrow_minor = p_escrow_minor, note = v_note
    where c.id = prior.id and c.company_id = cid and c.loan_id = p_loan_id
    returning c.id into rid;
  else
    insert into public.loan_payment_changes (company_id, loan_id, effective_date, escrow_minor, note)
    values (cid, p_loan_id, p_effective_date, p_escrow_minor, v_note)
    on conflict (loan_id, effective_date) do update
      set escrow_minor = excluded.escrow_minor, note = excluded.note
    returning id into rid;
  end if;

  return jsonb_build_object(
    'change_id', rid,
    'before', case when prior.id is null then null
      else jsonb_build_object('effective_date', prior.effective_date, 'escrow_minor', prior.escrow_minor, 'note', prior.note) end
  );
end;
$$;

revoke all on function public.answer_loan_escrow_change(uuid, date, bigint, text) from public, anon, authenticated, service_role;
grant execute on function public.answer_loan_escrow_change(uuid, date, bigint, text) to authenticated;

comment on function public.answer_loan_escrow_change(uuid, date, bigint, text) is
  'FLOW-1447: the app''s escrow answer in one call. Sets the loan''s escrow change on the date (adds it, or changes the one there) under the loan''s lock, of a loan of the caller''s company. Returns the change id and the change it replaced (before, or null).';

commit;
