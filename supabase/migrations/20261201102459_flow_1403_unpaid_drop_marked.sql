-- FLOW-1403. An invoice the owner marked paid by hand leaves list_unpaid, and Home's open-invoices flag no longer counts it.
--
-- A mark (invoice_paid_marks, FLOW-330, decision 0133) kept the row listed until the SUMIT sync brought in its receipt
-- and closed it. SUMIT is gone (FLOW-1384), so nothing closes it: a marked invoice stayed under "חשבוניות פתוחות" for
-- good, and a list of only marked rows never showed "הכל שולם". The owner picked option 3 on 2026-12-04: drop them on
-- the server.
--
-- 1. list_unpaid leaves out a row with a mark. Its 'marked_paid_at' key stays in every row, now always null, so the
--    answer's shape does not change for its readers: unpaid_overview's open sum (which already left marked rows
--    out), the month forecast (which counted them as still to come in, and now does not), flow-mcp's list_unpaid and an
--    app tab from before this deploy. Clearing the mark (set_invoice_paid(id, false), the toast's ביטול) deletes the
--    mark row, so the invoice is listed again on the next read. set_invoice_paid does not read list_unpaid.
-- 2. get_dashboard's has_open_imported_invoices (FLOW-1392) applies the same test, so a company whose only open rows
--    are marked gets no key, as one with none.
--
-- Both are patched in place from their live definitions, so signatures, volatility, security, search_path and grants
-- stay as they are. Each anchor must appear exactly once, or the migration aborts.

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

select pg_temp.patch('public.list_unpaid()',
  $a$      and inv.external_id is not null
      and not exists ($a$,
  $n$      and inv.external_id is not null
      -- FLOW-1403: a row the owner marked paid by hand is not open any more.
      and m.marked_at is null
      and not exists ($n$);

select pg_temp.patch('public.get_dashboard(date,date,text)',
  $a$        and inv.external_id is not null
        and not exists (
          select 1 from public.invoice_payment_links l
          where l.transaction_id = inv.id and l.company_id = inv.company_id
        )
        and inv.amount_gross$a$,
  $n$        and inv.external_id is not null
        and not exists (
          select 1 from public.invoice_payment_links l
          where l.transaction_id = inv.id and l.company_id = inv.company_id
        )
        -- FLOW-1403: nor one the owner marked paid by hand, as list_unpaid leaves it out.
        and not exists (
          select 1 from public.invoice_paid_marks pm
          where pm.transaction_id = inv.id and pm.company_id = inv.company_id
        )
        and inv.amount_gross$n$);

drop function pg_temp.patch(text, text, text, integer);

comment on function public.list_unpaid() is
  'Open SUMIT invoices for the Unpaid screen, oldest first, with the document''s download link (document_url), days_open, the document''s category (category_id, category_name), and the Mercury deposit that matches it (match) when one does. A linked invoice leaves the list, and so does one the owner marked paid by hand (FLOW-1403); marked_paid_at is always null. FLOW-335, FLOW-367.';

commit;
