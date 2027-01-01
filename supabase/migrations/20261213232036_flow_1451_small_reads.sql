-- FLOW-1451 (speed only, the same answers): three database reads do less work.
-- 1. private.utility_refund_categories: "החזר X" / "החזרי X" was an OR join (a nested loop over expense × income
--    categories). The two names are now rows joined by one equality, which hashes. They differ in length, so a
--    pair still matches at most once.
-- 2. private.loan_schedule_escrow_for_date: "the first due in that month" compared date_trunc of both sides, which
--    read every row of the loan. A half-open range on due_date uses loan_schedule_rows_company_loan_due_idx.
--    due_date and p_date are dates, so the month is the calendar month in any time zone.
-- 3. public.refile_utility_refund computed private.utility_bills(company, true) twice; it computes it once. The
--    body is patched in place: each anchor must be found exactly once, or the migration fails.
-- Signatures and grants stay.
-- CLI 2.118.0 runs each statement on its own. This file is one transaction.

begin;

set local lock_timeout = '5s';

create or replace function private.utility_refund_categories(p_company uuid)
returns table (bill_category_id uuid, category_id uuid, general boolean)
language sql
stable
set search_path = ''
as $$
  with c as (
    select x.id, x.kind,
      btrim(regexp_replace(regexp_replace(x.name, '^\s*\d+\s+', ''), '\s+', ' ', 'g')) as name
    from public.categories x
    where x.company_id = p_company
  )
  select c.id, c.id, false from c
  union all
  select e.id, i.id, false
  from c e
  cross join lateral (values ('החזר ' || e.name), ('החזרי ' || e.name)) as back(name)
  join c i on i.kind = 'income' and i.name = back.name
  where e.kind = 'expense' and e.name <> ''
  union all
  select e.id, i.id, true
  from c e
  join c i on i.kind = 'income' and i.name ~ '^החזרי? הוצאות (מ|ה|מה)?שוכר(ת|ים)?$'
  where e.kind = 'expense';
$$;

create or replace function private.loan_schedule_escrow_for_date(p_company uuid, p_loan uuid, p_date date)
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
       and s.due_date >= date_trunc('month', p_date::timestamp)::date
       and s.due_date < (date_trunc('month', p_date::timestamp) + interval '1 month')::date
     order by s.period limit 1),
    (select s.escrow_minor from public.loan_schedule_rows s
     where s.company_id = p_company and s.loan_id = p_loan and s.due_date <= p_date
     order by s.period desc limit 1)
  );
$$;

-- Replaces one anchor of a definition, found exactly once.
create function pg_temp.patched(p_def text, p_anchor text, p_new text)
returns text
language plpgsql
as $$
begin
  if (char_length(p_def) - char_length(replace(p_def, p_anchor, ''))) / char_length(p_anchor) <> 1 then
    raise exception 'refile_utility_refund is not the expected definition: %', p_anchor;
  end if;
  return replace(p_def, p_anchor, p_new);
end;
$$;

do $refile$
declare
  def text := pg_get_functiondef('public.refile_utility_refund(uuid,uuid)'::regprocedure);
begin
  def := pg_temp.patched(def, $a$  undo_id uuid;
$a$, $n$  undo_id uuid;
  bill_counted_category uuid;
$n$);
  def := pg_temp.patched(def, $a$  select coalesce(jsonb_agg(jsonb_build_object(
      'category_id', coalesce(ub.category_id, t.category_id)$a$, $n$  with bills as materialized (
    select * from private.utility_bills(cid, true)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'category_id', coalesce(ub.category_id, t.category_id)$n$);
  def := pg_temp.patched(def, $a$    ) order by t.doc_date, t.id), '[]'::jsonb)
  into matched
$a$, $n$    ) order by t.doc_date, t.id), '[]'::jsonb),
    (select b.category_id from bills b where b.id = bill.id)
  into matched, bill_counted_category
$n$);
  def := pg_temp.patched(def, $a$  left join private.utility_bills(cid, true) ub on ub.id = t.id
$a$, $n$  left join bills ub on ub.id = t.id
$n$);
  def := pg_temp.patched(def, $a$  bill.category_id := coalesce(
    (select ub.category_id from private.utility_bills(cid, true) ub where ub.id = bill.id), bill.category_id);
$a$, '');
  -- The bill's counted category is now read with the bills it refunds, so it is taken after that read.
  def := pg_temp.patched(def, $a$    and not x.keep_category and t.category_id is not null and t.project_id is not null;
$a$, $n$    and not x.keep_category and t.category_id is not null and t.project_id is not null;
  bill.category_id := coalesce(bill_counted_category, bill.category_id);
$n$);
  execute def;
end;
$refile$;

drop function pg_temp.patched(text, text, text);

commit;
