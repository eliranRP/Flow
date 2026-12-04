-- FLOW-1423. The loan page's check card can confirm the loan's flagged payments as correct, on the server.
--
-- FLOW-1419 (#1392, decision 0279) took "הפרטים נכונים" off the card because it only hid the card on one device. The
-- owner picked a real server action on 2026-12-04. public.clear_loan_split_review(uuid) clears one line's flag, but
-- 20261019135347_privilege_hardening.sql revoked it from authenticated as one of 11 definer RPCs that no client
-- called (decision 0193): hygiene, not a safety finding. Its checks stay the ones that matter here, and it stays
-- revoked: the app gets one loan-level action that runs it per line.
--
-- public.confirm_loan_split_review(p_loan_id) -> {loan_id, confirmed, left}:
-- - Who: an owner or an editor of the active company (private.current_company_id). A viewer gets 42501 "forbidden"
--   (as save_loan_split); no active company is "no company".
-- - Which loan: one of that company's. Another company's id, or one that is gone, is 42501 "forbidden". The loan
--   row is locked first (for no key update, as the parts check locks it), so two taps or two devices run one after
--   the other.
-- - Which lines: the loan's lines with flagged parts that loan_balances.flagged_parts counts (not removed, not void),
--   by date. Each is cleared through clear_loan_split_review, so each passes the same checks as one line: the
--   company's part, the books-closed lock (private.books_closed_check in set_loan_parts_review), the closed loan, and
--   the loan rules (the parts add up to the line, its currency, the balance).
-- - The books-closed lock refuses the whole call ("the books are closed through YYYY-MM-DD"), as every bulk action
--   that reaches a closed line does (20261111080447_books_closed_lock.sql): nothing is cleared.
-- - A line whose parts no longer pass the loan rules (23514: a re-sync changed its amount or currency, its
--   principal would pass the loan's, or it is dated after the loan closed) keeps its flag and is counted in "left";
--   the others are cleared. Those parts are not correct, so only an edit (save_loan_split) can clear them.
-- - Nothing to clear (a second device, a second tap) returns confirmed 0 and left 0.
-- - There is no undo: only the server's own checks set the flag (the sync and the restore triggers), and a person
--   never can. The app asks first.
--
-- Grants: authenticated executes it (the app); not anon, and not service_role (flow-mcp does not clear reviews,
-- 20261010140000_loan_followups.sql). clear_loan_split_review keeps its grants (none for a client).
-- supabase/tests/database/flow_1423_confirm_loan_review.test.sql checks it.

begin;

set local lock_timeout = '5s';

create function public.confirm_loan_split_review(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
  line record;
  confirmed integer := 0;
  left_flagged integer := 0;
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

  for line in
    select s.transaction_id
    from private.loan_parts s
    join public.transactions t on t.company_id = s.company_id and t.id = s.transaction_id
    where s.company_id = cid and s.loan_id = p_loan_id and s.needs_review
      and t.removed_at is null and t.line_status is distinct from 'void'::public.line_status
    group by s.transaction_id, t.doc_date
    order by t.doc_date, s.transaction_id
  loop
    begin
      perform public.clear_loan_split_review(line.transaction_id);
      confirmed := confirmed + 1;
    exception when check_violation then
      -- The loan rules refuse this line's parts as they stand: it keeps its flag for an edit.
      left_flagged := left_flagged + 1;
    end;
  end loop;

  return jsonb_build_object('loan_id', p_loan_id, 'confirmed', confirmed, 'left', left_flagged);
end;
$$;

revoke all on function public.confirm_loan_split_review(uuid) from public, anon, authenticated, service_role;
grant execute on function public.confirm_loan_split_review(uuid) to authenticated;

comment on function public.confirm_loan_split_review(uuid) is
  'FLOW-1423. Confirms the caller''s loan''s flagged payments as correct: clears each line through '
  'clear_loan_split_review (the books-closed lock refuses the whole call; a line the loan rules refuse keeps its '
  'flag). Returns {loan_id, confirmed, left}.';

commit;
