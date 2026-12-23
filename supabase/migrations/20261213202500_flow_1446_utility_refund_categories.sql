-- FLOW-1446 (the owner's report of 2026-12-23, decision 0265 item 14): a refund filed in the income category made
-- for it is a refund. A match needed the money-in line (or its part) in the bill's own category, but a bill sits
-- in an expense category and its refund in an income one ("X" and "החזר X"), so no refund filed that way was ever
-- matched. Now a bill's refund categories are its own, the income category named "החזר" and the bill's category,
-- and, after those, the general "החזרי הוצאות משוכרים". The exact rules (FLOW-1143, 1146, 1147) stay.
-- Also: a part that is exactly a bill the owner matched is that bill's, so its sibling part of the same category
-- is still read whole; such a refund raises no wrong-category note; a utility bill that is itself split counts
-- its utility parts on its own property; list_utility_income says which parts are of the bill's type, with memos.
-- The bodies are patched in place: each anchor must be found exactly once, or the migration fails. The signatures
-- and grants stay.
-- CLI 2.118.0 runs each statement on its own. This file is one transaction.

begin;

set local lock_timeout = '5s';

-- The categories a bill's refund may be filed to, per bill category. general marks the shared one, tried last.
create function private.utility_refund_categories(p_company uuid)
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
  join c i on i.kind = 'income' and i.name in ('החזר ' || e.name, 'החזרי ' || e.name)
  where e.kind = 'expense' and e.name <> ''
  union all
  select e.id, i.id, true
  from c e
  join c i on i.kind = 'income' and i.name ~ '^החזרי? הוצאות (מ|ה|מה)?שוכר(ת|ים)?$'
  where e.kind = 'expense';
$$;
revoke all on function private.utility_refund_categories(uuid) from public, anon, authenticated;
comment on function private.utility_refund_categories(uuid) is
  'FLOW-1446 (decision 0265): for each bill category, the categories its refund may be filed to: its own, the income category named החזר and its name, and the general החזרי הוצאות משוכרים (general: tried last).';

-- A matched payment filed elsewhere: neither its category (unsplit) nor one of its parts takes the bill's refunds.
create or replace function private.utility_wrong_category(p_company uuid, p_payment uuid, p_category uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  with ok as materialized (
    select k.category_id from private.utility_refund_categories(p_company) k where k.bill_category_id = p_category
  )
  select p_category is not null
    and not exists (
      select 1 from public.transactions t
      where t.id = p_payment and t.company_id = p_company and t.category_id in (select ok.category_id from ok)
        and not exists (select 1 from private.split_parts x where x.transaction_id = t.id)
    )
    and not exists (
      select 1 from private.split_parts x
      where x.company_id = p_company and x.transaction_id = p_payment and not x.draft
        and x.category_id in (select ok.category_id from ok)
    );
$$;

-- The bills of the company's tenant-paid utilities (p_all: of every utility, company-paid too): posted expense
-- lines that are not credit notes, of more than one unit of the currency. A line split by category counts its
-- utility parts on its own property: their sum, in the line's category when one of them is, else the largest
-- part's. A split line filed under the utilities with no such part is not a bill.
create or replace function private.utility_bills(p_company uuid, p_all boolean default false)
returns setof private.utility_bill
language sql
stable
set search_path = ''
as $$
  with cats as materialized (
    select private.utility_category_ids(p_company, 'חשבונות', 'expense') as ids
  ),
  lines as (
    select t.id, t.project_id, t.supplier_id, t.currency, t.doc_date,
      case when own.amount is not null then own.category_id else t.category_id end as category_id,
      case
        when own.amount is not null then own.amount
        when t.category_id = any (cats.ids) and exists (
          select 1 from private.split_parts x where x.transaction_id = t.id and not x.draft
        ) then 0
        else t.amount_original
      end as amount
    from public.transactions t
    join private.utility_keys(p_company) k
      on k.project_id = t.project_id and k.supplier_id = t.supplier_id and k.currency = t.currency
    cross join cats
    left join lateral (
      select sum(sp.amount_minor)::bigint as amount,
        (array_agg(sp.category_id order by (sp.category_id = t.category_id) desc nulls last,
          sp.amount_minor desc, sp.ordinal))[1] as category_id
      from private.split_parts sp
      where sp.transaction_id = t.id and sp.company_id = p_company and not sp.draft
        and coalesce(sp.project_id, t.project_id) = t.project_id
        and sp.category_id = any (cats.ids)
    ) own on true
    where t.company_id = p_company
      and (p_all or k.payer = 'tenant')
      and t.direction = 'expense'
      and t.doc_kind <> 'credit'
      and t.removed_at is null
      and t.line_status = 'posted'
      and t.amount_original > 100
  )
  select l.id, l.project_id, l.supplier_id, l.currency, l.category_id, l.doc_date, l.amount
  from lines l
  where l.amount > 100;
$$;

-- Replaces one anchor of a definition, found exactly once.
create function pg_temp.patched(p_fn text, p_def text, p_anchor text, p_new text)
returns text
language plpgsql
as $$
begin
  if (char_length(p_def) - char_length(replace(p_def, p_anchor, ''))) / char_length(p_anchor) <> 1 then
    raise exception '% is not the expected definition: %', p_fn, p_anchor;
  end if;
  return replace(p_def, p_anchor, p_new);
end;
$$;

do $rows$
declare
  fn text := 'private.utility_refund_rows(uuid,date,uuid)';
  def text := pg_get_functiondef('private.utility_refund_rows(uuid,date,uuid)'::regprocedure);
begin
  def := pg_temp.patched(fn, def, $a$    om as materialized (
      select closed_pay[u.ord] as pay_id, u.category_id, sum(u.amount)::bigint as amount
      from unnest(bills) with ordinality as u(id, project_id, supplier_id, currency, category_id, doc_date, amount, ord)
      where closed[u.ord] = 'matched' and closed_pay[u.ord] is not null
      group by 1, 2
    ),
$a$, $n$    om as materialized (
      select closed_pay[u.ord] as pay_id, u.category_id, u.amount,
        row_number() over (partition by closed_pay[u.ord], u.category_id, u.amount order by u.ord) as rn
      from unnest(bills) with ordinality as u(id, project_id, supplier_id, currency, category_id, doc_date, amount, ord)
      where closed[u.ord] = 'matched' and closed_pay[u.ord] is not null
    ),
    -- FLOW-1446: the categories each bill category's refund may be filed to.
    rc as materialized (
      select * from private.utility_refund_categories(p_company)
    ),
    -- A part of exactly the amount of a bill the owner matched to its line is that bill's, one part for one bill:
    -- a part in the bill's own refund categories first, then a general one. A sibling part stays whole.
    -- op: the parts that could be a matched bill's, per bill category, numbered.
    op as materialized (
      select sp.transaction_id, sp.ordinal, sp.amount_minor, m.category_id as bill_category_id, m.bills,
        row_number() over (partition by sp.transaction_id, m.category_id, sp.amount_minor order by sp.ordinal) as rn
      from (select om.pay_id, om.category_id, om.amount, count(*) as bills from om group by 1, 2, 3) m
      join private.split_parts sp on sp.transaction_id = m.pay_id and sp.company_id = p_company and not sp.draft
        and sp.amount_minor = m.amount
      join rc on rc.bill_category_id = m.category_id and rc.category_id = sp.category_id and not rc.general
    ),
    -- The matched bills no own part covers, and the general parts that can cover them.
    og as materialized (
      select om.*, row_number() over (partition by om.pay_id, om.amount order by om.category_id, om.rn) as grn
      from om
      where om.rn > (
        select count(*) from op
        where op.transaction_id = om.pay_id and op.bill_category_id = om.category_id and op.amount_minor = om.amount
      )
    ),
    gp as materialized (
      select sp.transaction_id, sp.ordinal, sp.amount_minor,
        row_number() over (partition by sp.transaction_id, sp.amount_minor order by sp.ordinal) as rn
      from private.split_parts sp
      where sp.company_id = p_company and not sp.draft and sp.transaction_id in (select og.pay_id from og)
        and sp.category_id in (select rc.category_id from rc where rc.general)
    ),
    taken_parts as materialized (
      select op.transaction_id, op.ordinal from op where op.rn <= op.bills
      union
      select gp.transaction_id, gp.ordinal from gp
      join og on og.pay_id = gp.transaction_id and og.amount = gp.amount_minor and og.grn = gp.rn
    ),
    -- The matched bills no single part is: what they take is spread over their categories' parts, as before.
    loose as materialized (
      select og.pay_id, og.category_id, og.amount from og
      where not exists (
        select 1 from gp where gp.transaction_id = og.pay_id and gp.amount_minor = og.amount and gp.rn = og.grn
      )
    ),
$n$);
  def := pg_temp.patched(fn, def, $a$          sp.amount_minor - coalesce((
            select sum(m.amount) from om m where m.pay_id = p.id and m.category_id = sp.category_id
          ), 0)
$a$, $n$          case when exists (
            select 1 from taken_parts x where x.transaction_id = p.id and x.ordinal = sp.ordinal
          ) then 0 else sp.amount_minor - coalesce((
            select sum(m.amount) from loose m
            join rc on rc.bill_category_id = m.category_id and rc.category_id = sp.category_id
            where m.pay_id = p.id
          ), 0) end
$n$);
  def := pg_temp.patched(fn, def, $a$    from subs s
    join pays p
      on p.currency = s.currency and p.amount = s.total and p.project_id = s.project_id and p.category_id = s.category_id
$a$, $n$    from subs s
    join rc on rc.bill_category_id = s.category_id
    join pays p
      on p.currency = s.currency and p.amount = s.total and p.project_id = s.project_id and p.category_id = rc.category_id
$n$);
  -- The bill's own refund categories come before the general one.
  def := pg_temp.patched(fn, def, $a$    order by rule, s.owner, days_apart, s.size, p.id
$a$, $n$    order by rule, rc.general, s.owner, days_apart, s.size, p.id, p.pord
$n$);
  execute def;
end;
$rows$;

do $list$
declare
  fn text := 'public.list_utility_refunds(uuid,date,boolean)';
  def text := pg_get_functiondef('public.list_utility_refunds(uuid,date,boolean)'::regprocedure);
begin
  def := pg_temp.patched(fn, def, $a$    with r as materialized (
      select * from private.utility_refund_rows(cid, today, p_project_id)
    ),
$a$, $n$    with r as materialized (
      select * from private.utility_refund_rows(cid, today, p_project_id)
    ),
    -- FLOW-1446: the categories each bill category's refund may be filed to.
    rc as materialized (
      select * from private.utility_refund_categories(cid)
    ),
$n$);
  def := pg_temp.patched(fn, def, $a$                where x.transaction_id = pt.id and x.category_id = r.category_id and not x.draft) as part_in_bill,
$a$, $n$                join rc on rc.bill_category_id = r.category_id and rc.category_id = x.category_id
                where x.transaction_id = pt.id and not x.draft) as part_in_bill,
        exists (select 1 from rc
                where rc.bill_category_id = r.category_id and rc.category_id = pt.category_id) as line_in_bill,
$n$);
  def := pg_temp.patched(fn, def, $a$          and not (p.category_id is not distinct from r.category_id and not p.split)
$a$, $n$          and not (p.line_in_bill and not p.split)
$n$);
  -- A part's memo, so a reader can tell two parts of one category apart.
  def := pg_temp.patched(fn, def, $a$              'amount_minor', sp.amount_minor
            ) order by sp.ordinal)
$a$, $n$              'amount_minor', sp.amount_minor,
              'memo', sp.memo
            ) order by sp.ordinal)
$n$);
  execute def;
end;
$list$;

do $income$
declare
  fn text := 'public.list_utility_income(uuid,integer,date)';
  def text := pg_get_functiondef('public.list_utility_income(uuid,integer,date)'::regprocedure);
begin
  def := pg_temp.patched(fn, def, $a$  b as (
    select r.*, (r.doc_date$a$, $n$  -- FLOW-1446: the categories each bill category's refund may be filed to.
  rc as materialized (
    select * from private.utility_refund_categories(cid)
  ),
  b as (
    select r.*, (r.doc_date$n$);
  def := pg_temp.patched(fn, def, $a$          'category_name', tc.name,
$a$, $n$          'category_name', tc.name,
          'refund_category', exists (
            select 1 from rc where rc.bill_category_id = b.category_id and rc.category_id = t.category_id
          ),
$n$);
  def := pg_temp.patched(fn, def, $a$                'category_name', spc.name,
                'amount_minor', sp.amount_minor
$a$, $n$                'category_name', spc.name,
                'refund_category', exists (
                  select 1 from rc where rc.bill_category_id = b.category_id and rc.category_id = sp.category_id
                ),
                'amount_minor', sp.amount_minor,
                'memo', sp.memo
$n$);
  execute def;
end;
$income$;

-- The one-tap fix moves or splits off what the bill counts: a split bill's utility parts, not the whole line.
do $refile$
declare
  fn text := 'public.refile_utility_refund(uuid,uuid)';
  def text := pg_get_functiondef('public.refile_utility_refund(uuid,uuid)'::regprocedure);
begin
  def := pg_temp.patched(fn, def, $a$      'category_id', t.category_id, 'amount', t.amount_original, 'doc_date', t.doc_date,
      'wrong', private.utility_wrong_category(cid, pay.id, t.category_id)
$a$, $n$      'category_id', coalesce(ub.category_id, t.category_id), 'amount', coalesce(ub.amount, t.amount_original),
      'doc_date', t.doc_date,
      'wrong', private.utility_wrong_category(cid, pay.id, coalesce(ub.category_id, t.category_id))
$n$);
  def := pg_temp.patched(fn, def, $a$  join public.transactions t on t.id = x.bill_transaction_id and t.company_id = cid
  where x.company_id = cid and x.state = 'matched' and x.payment_transaction_id = pay.id
    and not x.keep_category$a$, $n$  join public.transactions t on t.id = x.bill_transaction_id and t.company_id = cid
  left join private.utility_bills(cid, true) ub on ub.id = t.id
  where x.company_id = cid and x.state = 'matched' and x.payment_transaction_id = pay.id
    and not x.keep_category$n$);
  def := pg_temp.patched(fn, def, $a$  -- A refund the owner keeps where it is (keep_category) is not moved, not even by a sibling's refile.
$a$, $n$  bill.category_id := coalesce(
    (select ub.category_id from private.utility_bills(cid, true) ub where ub.id = bill.id), bill.category_id);
  -- A refund the owner keeps where it is (keep_category) is not moved, not even by a sibling's refile.
$n$);
  execute def;
end;
$refile$;

drop function pg_temp.patched(text, text, text, text);

commit;
