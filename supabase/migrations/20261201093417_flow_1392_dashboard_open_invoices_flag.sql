-- FLOW-1392. get_dashboard says whether the company has open imported invoices, so a cold Home asks for list_unpaid only then.
--
-- Home's boot sends list_unpaid as one of its 16 requests and Home reads it. The list holds only invoices with an
-- external_id (list_unpaid: doc_kind 'invoice', external_id not null), which only the SUMIT sync wrote; a manual
-- invoice has none, and Mercury sends no invoice. SUMIT is gone (FLOW-1384), so the answer is [] for every company
-- without SUMIT history and can only shrink for one that has it. The app asks list_unpaid only when it can be non-empty.
--
-- get_dashboard (a read Home already makes at boot) adds
--   "has_open_imported_invoices": true
-- when list_unpaid would answer at least one row, and nothing at all (no key, not even false) for any other company,
-- the "only when set" rule of FLOW-1366 and FLOW-1368. The test is list_unpaid's own: the same open-document rows
-- (not removed, doc_kind 'invoice', external_id set, no payment link) with the same open amount (the invoice's
-- gross plus its credits less its receipts) that is not zero. A row the owner marked paid is still a row there, so
-- it counts here too: Home draws the same either way.
--
-- Old tabs keep working during a deploy: the migration lands before the app, and an app build that does not know the
-- key ignores it (the schema is not strict) and goes on reading list_unpaid as before. flow-mcp's get_dashboard
-- consumers read named fields (totalsOf, the export's company name), so their output is unchanged.
--
-- get_dashboard is patched in place from its live definition, so its signature, volatility, security, search_path,
-- grants and comment stay as they are. The anchor must appear exactly once, or the migration aborts.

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

select pg_temp.patch('public.get_dashboard(date,date,text)',
  $a$    'after_overhead', coalesce((select c.after_overhead from public.companies c where c.id = cid), false)
  );$a$,
  $n$    'after_overhead', coalesce((select c.after_overhead from public.companies c where c.id = cid), false)
  ) || case
    -- FLOW-1392: list_unpaid would answer a row (its open documents, its open amount), and nothing for any other company.
    when exists (
      select 1
      from public.transactions inv
      where inv.company_id = cid
        and inv.removed_at is null
        and inv.doc_kind = 'invoice'
        and inv.external_id is not null
        and not exists (
          select 1 from public.invoice_payment_links l
          where l.transaction_id = inv.id and l.company_id = inv.company_id
        )
        and inv.amount_gross
          + coalesce((
            select sum(cred.amount_gross)::bigint
            from public.transactions cred
            where cred.company_id = inv.company_id
              and cred.removed_at is null
              and cred.doc_kind = 'credit'
              and cred.linked_external_id = inv.external_id
          ), 0)
          - coalesce((
            select sum(rec.amount_gross)::bigint
            from public.transactions rec
            where rec.company_id = inv.company_id
              and rec.removed_at is null
              and rec.doc_kind = 'receipt'
              and rec.linked_external_id = inv.external_id
          ), 0) <> 0
    ) then jsonb_build_object('has_open_imported_invoices', true)
    else '{}'::jsonb
  end;$n$);

drop function pg_temp.patch(text, text, text, integer);

commit;
