-- FLOW-1386. Extended reports for the assistant (MCP only): the trial balance, the general ledger, the
-- journal, the cash flow statement (indirect) and the depreciation schedule. Decision 0275.
--
-- Every report reads the ledger legs by the balance sheet's rule (mcp_balance_sheet): a posted line
-- that is not removed counts from its doc_date, and draft legs do not count. Amounts are per currency,
-- never converted. Debits are positive and credits negative in the legs (decision 0208); the reports
-- show both as positive debit_minor and credit_minor columns. Any member reads.

begin;

-- ---------------------------------------------------------------------------
-- 1. The legs a report reads.
-- ---------------------------------------------------------------------------
create function private.report_legs(p_company uuid, p_from date, p_to date, p_project uuid)
returns table (
  leg_id uuid, transaction_id uuid, doc_date date, currency text, account_id uuid, account_name text,
  account_type text, is_bank boolean, is_system boolean, project_id uuid, amount_minor bigint, leg_kind text,
  ordinal integer, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.transaction_id, t.doc_date, coalesce(t.currency, 'ILS'), a.id, a.name, a.type::text,
    a.is_bank, a.is_system, l.project_id, l.amount_minor, l.leg_kind, l.ordinal, t.created_at
  from public.legs l
  join public.transactions t
    on t.id = l.transaction_id and t.company_id = l.company_id
   and t.removed_at is null and t.line_status = 'posted'
   and (p_from is null or t.doc_date >= p_from) and (p_to is null or t.doc_date <= p_to)
  join public.accounts a on a.id = l.account_id and a.company_id = l.company_id
  where l.company_id = p_company and not l.draft
    and (p_project is null or l.project_id = p_project);
$$;
revoke all on function private.report_legs(uuid, date, date, uuid) from public, anon, authenticated, service_role;

create function private.report_company(p_project uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_project is not null and not exists (select 1 from public.projects p where p.id = p_project and p.company_id = cid) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  return cid;
end;
$$;
revoke all on function private.report_company(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The trial balance.
-- ---------------------------------------------------------------------------
-- Every account's balance as of p_as_of: the balance-sheet accounts from the start, the income and
-- expense accounts from p_year_start (default 1 January of p_as_of's year), and the P&L before that
-- as one line, retained earnings from prior periods. Debits equal credits in each currency.
create function public.mcp_trial_balance(p_as_of date default null, p_year_start date default null, p_project_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.report_company(p_project_id);
  as_of date := coalesce(p_as_of, current_date);
  year_start date := coalesce(p_year_start, date_trunc('year', coalesce(p_as_of, current_date))::date);
begin
  if year_start > as_of then
    raise exception 'validation';
  end if;
  return jsonb_build_object(
    'as_of', as_of,
    'year_start', year_start,
    'project_id', p_project_id,
    'currencies', coalesce((
      with legs as (
        select * from private.report_legs(cid, null, as_of, p_project_id)
      ), bal as (
        select l.currency, l.account_id, l.account_name, l.account_type, sum(l.amount_minor)::bigint as m
        from legs l
        where l.account_type in ('asset', 'liability', 'equity') or l.doc_date >= year_start
        group by 1, 2, 3, 4
        union all
        select l.currency, null, 'Retained earnings (prior periods)', 'equity', sum(l.amount_minor)::bigint
        from legs l
        where l.account_type in ('income', 'expense') and l.doc_date < year_start
        group by 1
      ), cur as (
        select b.currency,
          coalesce(sum(b.m) filter (where b.m > 0), 0)::bigint as debits,
          coalesce(-sum(b.m) filter (where b.m < 0), 0)::bigint as credits
        from bal b group by b.currency
      )
      select jsonb_agg(jsonb_build_object(
          'currency', c.currency,
          'accounts', coalesce((
            select jsonb_agg(jsonb_build_object(
                'account_id', b.account_id, 'name', b.account_name, 'type', b.account_type,
                'debit_minor', greatest(b.m, 0), 'credit_minor', greatest(-b.m, 0))
              order by case b.account_type when 'asset' then 1 when 'liability' then 2 when 'equity' then 3
                when 'income' then 4 else 5 end, b.account_name)
            from bal b where b.currency = c.currency and b.m <> 0), '[]'::jsonb),
          'total_debit_minor', c.debits,
          'total_credit_minor', c.credits,
          'balanced', c.debits = c.credits
        ) order by c.currency)
      from cur c
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The general ledger.
-- ---------------------------------------------------------------------------
-- With no account: every account's opening balance (before p_from), debits, credits and closing
-- balance in the period. With an account: its lines in the period, oldest first, each with the running
-- balance, paged.
create function public.mcp_general_ledger(
  p_from date,
  p_to date,
  p_account_id uuid default null,
  p_project_id uuid default null,
  p_currency text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.report_company(p_project_id);
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  off integer := greatest(coalesce(p_offset, 0), 0);
  acct public.accounts%rowtype;
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'validation';
  end if;
  if p_account_id is null then
    return jsonb_build_object('from', p_from, 'to', p_to, 'project_id', p_project_id, 'accounts', coalesce((
      with legs as (
        select * from private.report_legs(cid, null, p_to, p_project_id) l
        where p_currency is null or l.currency = p_currency
      ), s as (
        select l.currency, l.account_id, l.account_name, l.account_type,
          coalesce(sum(l.amount_minor) filter (where l.doc_date < p_from), 0)::bigint as opening,
          coalesce(sum(l.amount_minor) filter (where l.doc_date >= p_from and l.amount_minor > 0), 0)::bigint as debits,
          coalesce(-sum(l.amount_minor) filter (where l.doc_date >= p_from and l.amount_minor < 0), 0)::bigint as credits,
          count(*) filter (where l.doc_date >= p_from) as n
        from legs l group by 1, 2, 3, 4
      )
      select jsonb_agg(jsonb_build_object(
          'currency', s.currency, 'account_id', s.account_id, 'name', s.account_name, 'type', s.account_type,
          'opening_minor', s.opening, 'debit_minor', s.debits, 'credit_minor', s.credits,
          'closing_minor', s.opening + s.debits - s.credits, 'lines', s.n)
        order by s.currency, case s.account_type when 'asset' then 1 when 'liability' then 2 when 'equity' then 3
          when 'income' then 4 else 5 end, s.account_name)
      from s where s.opening <> 0 or s.n > 0
    ), '[]'::jsonb), 'rule', 'balances are debit positive, credit negative; closing = opening + debits - credits');
  end if;

  select * into acct from public.accounts a where a.company_id = cid and a.id = p_account_id;
  if not found then
    return null;
  end if;
  return (
    with legs as (
      select * from private.report_legs(cid, null, p_to, p_project_id) l
      where l.account_id = p_account_id and (p_currency is null or l.currency = p_currency)
    ), opening as (
      select l.currency, sum(l.amount_minor)::bigint as m from legs l where l.doc_date < p_from group by 1
    ), lines as (
      select l.*, sum(l.amount_minor) over (partition by l.currency
          order by l.doc_date, l.created_at, l.transaction_id, l.ordinal, l.leg_id) as run,
        row_number() over (order by l.doc_date, l.created_at, l.transaction_id, l.ordinal, l.leg_id) as rn
      from legs l where l.doc_date >= p_from
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'project_id', p_project_id,
      'account', jsonb_build_object('account_id', acct.id, 'name', acct.name, 'type', acct.type),
      'opening', coalesce((select jsonb_agg(jsonb_build_object('currency', o.currency, 'balance_minor', o.m)) from opening o), '[]'::jsonb),
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object(
            'date', x.doc_date, 'transaction_id', x.transaction_id,
            'description', t.description,
            'reference', (select j.reference from public.journal_entries j where j.transaction_id = x.transaction_id),
            'project_id', x.project_id,
            'project_name', (select p.name from public.projects p where p.id = x.project_id and p.company_id = cid),
            'currency', x.currency,
            'debit_minor', greatest(x.amount_minor, 0), 'credit_minor', greatest(-x.amount_minor, 0),
            'balance_minor', x.run + coalesce((select o.m from opening o where o.currency = x.currency), 0))
          order by x.rn)
        from lines x
        join public.transactions t on t.id = x.transaction_id
        where x.rn > off and x.rn <= off + lim), '[]'::jsonb),
      'has_more', (select count(*) from lines) > off + lim,
      'limit', lim, 'offset', off)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The journal.
-- ---------------------------------------------------------------------------
-- Every line in the period with its legs, oldest first, paged by line.
create function public.mcp_journal(
  p_from date,
  p_to date,
  p_project_id uuid default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.report_company(p_project_id);
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  off integer := greatest(coalesce(p_offset, 0), 0);
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'validation';
  end if;
  -- The page is chosen from the lines first (one more than the limit tells has_more), and only the
  -- page's legs are read, by line, through legs_txn_idx.
  return (
    with page as (
      select t.id, t.doc_date, t.created_at, coalesce(t.currency, 'ILS') as currency, t.description, t.source
      from public.transactions t
      where t.company_id = cid and t.removed_at is null and t.line_status = 'posted'
        and t.doc_date between p_from and p_to
        and exists (
          select 1 from public.legs l
          where l.company_id = cid and l.transaction_id = t.id and not l.draft
            and (p_project_id is null or l.project_id = p_project_id))
      order by t.doc_date, t.created_at, t.id
      limit lim + 1 offset off
    ), shown as (
      select p.*, row_number() over (order by p.doc_date, p.created_at, p.id) as rn from page p
    ), legs as (
      select l.transaction_id, l.id, l.account_id, a.name as account_name, a.type::text as account_type, a.is_bank,
        l.project_id, l.amount_minor, l.ordinal
      from shown s
      join public.legs l on l.company_id = cid and l.transaction_id = s.id and not l.draft
      join public.accounts a on a.id = l.account_id and a.company_id = l.company_id
      where s.rn <= lim
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'project_id', p_project_id,
      'entries', coalesce((
        select jsonb_agg(jsonb_build_object(
            'transaction_id', s.id, 'date', s.doc_date, 'currency', s.currency,
            'description', s.description, 'source', s.source,
            'kind', case when j.transaction_id is not null then 'journal_entry'
              when exists (select 1 from legs k where k.transaction_id = s.id and k.is_bank) then 'bank'
              else 'other' end,
            'reference', j.reference,
            'legs', (select jsonb_agg(jsonb_build_object(
                'account_id', k.account_id, 'account_name', k.account_name, 'account_type', k.account_type,
                'project_id', k.project_id,
                'debit_minor', greatest(k.amount_minor, 0), 'credit_minor', greatest(-k.amount_minor, 0))
              order by case when k.amount_minor > 0 then 0 else 1 end, k.ordinal, k.id)
              from legs k where k.transaction_id = s.id),
            'balanced', (select sum(k.amount_minor) = 0 from legs k where k.transaction_id = s.id))
          order by s.rn)
        from shown s
        left join public.journal_entries j on j.transaction_id = s.id
        where s.rn <= lim), '[]'::jsonb),
      'has_more', (select count(*) from shown) > lim,
      'limit', lim, 'offset', off)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The cash flow statement (indirect).
-- ---------------------------------------------------------------------------
-- Where a balance-sheet account's change goes. Depreciation is added back on its own line.
create function private.cash_flow_section(p_name text, p_type text, p_is_system boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name = 'Accumulated depreciation' then 'depreciation'
    when p_name in ('Property') then 'investing'
    when p_name in ('Loan principal', 'Owner capital') then 'financing'
    when p_name in ('Escrow', 'Security deposit held', 'Transfers in transit', 'Suspense', 'VAT control', 'Prepaid expenses')
      or (p_is_system and p_type in ('asset', 'liability')) then 'operating'
    when p_type = 'asset' then 'investing'
    else 'financing'
  end;
$$;
revoke all on function private.cash_flow_section(text, text, boolean) from public, anon, authenticated, service_role;

create function public.mcp_cash_flow_statement(p_from date, p_to date, p_project_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.report_company(p_project_id);
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'validation';
  end if;
  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'project_id', p_project_id,
    'rule', 'indirect method: net income, depreciation added back, then the change of every other balance-sheet account by section; it reconciles to the bank accounts'' change',
    'currencies', coalesce((
      with legs as (
        select * from private.report_legs(cid, null, p_to, p_project_id)
      ), cur as (
        select distinct l.currency from legs l
      ), items as (
        select l.currency, l.account_id, l.account_name,
          private.cash_flow_section(l.account_name, l.account_type, l.is_system) as section,
          -sum(l.amount_minor)::bigint as effect
        from legs l
        where l.doc_date >= p_from and not l.is_bank and l.account_type in ('asset', 'liability', 'equity')
        group by 1, 2, 3, 4
        having sum(l.amount_minor) <> 0
      ), totals as (
        select c.currency,
          coalesce((select -sum(l.amount_minor) from legs l where l.currency = c.currency and l.doc_date >= p_from
            and l.account_type in ('income', 'expense')), 0)::bigint as net_income,
          coalesce((select sum(i.effect) from items i where i.currency = c.currency and i.section = 'depreciation'), 0)::bigint as dep,
          coalesce((select sum(i.effect) from items i where i.currency = c.currency and i.section = 'operating'), 0)::bigint as op,
          coalesce((select sum(i.effect) from items i where i.currency = c.currency and i.section = 'investing'), 0)::bigint as inv,
          coalesce((select sum(i.effect) from items i where i.currency = c.currency and i.section = 'financing'), 0)::bigint as fin,
          coalesce((select sum(l.amount_minor) from legs l where l.currency = c.currency and l.is_bank and l.doc_date < p_from), 0)::bigint as cash_open,
          coalesce((select sum(l.amount_minor) from legs l where l.currency = c.currency and l.is_bank and l.doc_date >= p_from), 0)::bigint as cash_change
        from cur c
      )
      select jsonb_agg(jsonb_build_object(
          'currency', t.currency,
          'net_income_minor', t.net_income,
          'depreciation_minor', t.dep,
          'operating', jsonb_build_object('total_minor', t.net_income + t.dep + t.op, 'changes', coalesce((
            select jsonb_agg(jsonb_build_object('account_id', i.account_id, 'name', i.account_name, 'amount_minor', i.effect) order by i.account_name)
            from items i where i.currency = t.currency and i.section = 'operating'), '[]'::jsonb)),
          'investing', jsonb_build_object('total_minor', t.inv, 'changes', coalesce((
            select jsonb_agg(jsonb_build_object('account_id', i.account_id, 'name', i.account_name, 'amount_minor', i.effect) order by i.account_name)
            from items i where i.currency = t.currency and i.section = 'investing'), '[]'::jsonb)),
          'financing', jsonb_build_object('total_minor', t.fin, 'changes', coalesce((
            select jsonb_agg(jsonb_build_object('account_id', i.account_id, 'name', i.account_name, 'amount_minor', i.effect) order by i.account_name)
            from items i where i.currency = t.currency and i.section = 'financing'), '[]'::jsonb)),
          'net_change_minor', t.net_income + t.dep + t.op + t.inv + t.fin,
          'cash_opening_minor', t.cash_open,
          'cash_change_minor', t.cash_change,
          'cash_closing_minor', t.cash_open + t.cash_change,
          'reconciles', t.net_income + t.dep + t.op + t.inv + t.fin = t.cash_change
        ) order by t.currency)
      from totals t
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The depreciation schedule of a year.
-- ---------------------------------------------------------------------------
-- Per asset: the cost, accumulated depreciation at the start of the year, the year's depreciation
-- (posted, planned and prior), accumulated at the end, and the net book value; totals per project
-- (Schedule E, line 18) and for the assets placed in service that year (Form 4562, Part III).
create function public.mcp_depreciation_schedule(p_year integer default null, p_project_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.report_company(p_project_id);
  y integer := coalesce(p_year, extract(year from current_date)::integer);
  y0 date;
  y1 date;
begin
  if y not between 1950 and 2200 then
    raise exception 'validation';
  end if;
  y0 := make_date(y, 1, 1);
  y1 := make_date(y + 1, 1, 1);
  return (
    with a as (
      select x.* from public.fixed_assets x
      where x.company_id = cid and (p_project_id is null or x.project_id = p_project_id)
        and x.placed_in_service < y1
    ), r as (
      select a.id,
        coalesce(sum(d.amount_minor) filter (where d.period < y0), 0)::bigint as opening,
        coalesce(sum(d.amount_minor) filter (where d.period >= y0 and d.period < y1), 0)::bigint as year_total,
        coalesce(sum(d.amount_minor) filter (where d.period >= y0 and d.period < y1 and d.entry_id is not null), 0)::bigint as year_posted,
        coalesce(sum(d.amount_minor) filter (where d.period >= y0 and d.period < y1 and d.kind = 'prior'), 0)::bigint as year_prior,
        coalesce(sum(d.amount_minor) filter (where d.period >= y0 and d.period < y1 and d.kind = 'depreciation' and d.entry_id is null), 0)::bigint as year_planned
      from a left join public.depreciation_rows d on d.company_id = cid and d.asset_id = a.id
      group by a.id
    )
    select jsonb_build_object(
      'year', y, 'project_id', p_project_id,
      'assets', coalesce((
        select jsonb_agg(jsonb_build_object(
            'asset_id', a.id, 'name', a.name, 'project_id', a.project_id,
            'project_name', (select p.name from public.projects p where p.id = a.project_id and p.company_id = cid),
            'asset_class', a.asset_class, 'recovery_years', a.recovery_years, 'placed_in_service', a.placed_in_service,
            'currency', a.currency, 'cost_basis_minor', a.cost_basis_minor, 'land_minor', a.land_minor,
            'depreciable_minor', a.cost_basis_minor - a.land_minor - a.salvage_minor,
            'accumulated_start_minor', r.opening,
            'depreciation_minor', r.year_total,
            'posted_minor', r.year_posted, 'planned_minor', r.year_planned, 'prior_minor', r.year_prior,
            'accumulated_end_minor', r.opening + r.year_total,
            'net_book_value_end_minor', a.cost_basis_minor - r.opening - r.year_total,
            'disposed_on', a.disposed_on)
          order by a.placed_in_service, a.name)
        from a join r on r.id = a.id), '[]'::jsonb),
      'by_project', coalesce((
        select jsonb_agg(jsonb_build_object('project_id', q.project_id, 'project_name', q.project_name,
            'currency', q.currency, 'depreciation_minor', q.total) order by q.project_name nulls last)
        from (
          select a.project_id, (select p.name from public.projects p where p.id = a.project_id and p.company_id = cid) as project_name,
            a.currency, sum(r.year_total)::bigint as total
          from a join r on r.id = a.id group by 1, 2, 3
        ) q), '[]'::jsonb),
      'placed_in_service_this_year', coalesce((
        select jsonb_agg(jsonb_build_object('asset_class', q.asset_class, 'currency', q.currency,
            'basis_minor', q.basis, 'depreciation_minor', q.total, 'assets', q.n) order by q.asset_class)
        from (
          select a.asset_class, a.currency, sum(a.cost_basis_minor - a.land_minor - a.salvage_minor)::bigint as basis,
            sum(r.year_total)::bigint as total, count(*) as n
          from a join r on r.id = a.id where a.placed_in_service >= y0 group by 1, 2
        ) q), '[]'::jsonb),
      'note', 'planned_minor is not on the books yet: it posts at each month''s end. Mid-quarter convention, bonus depreciation and section 179 are not modeled.'
    )
  );
end;
$$;

do $grants$
declare
  fn text;
begin
  foreach fn in array array[
    'public.mcp_trial_balance(date,date,uuid)',
    'public.mcp_general_ledger(date,date,uuid,uuid,text,integer,integer)',
    'public.mcp_journal(date,date,uuid,integer,integer)',
    'public.mcp_cash_flow_statement(date,date,uuid)',
    'public.mcp_depreciation_schedule(integer,uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end
$grants$;

commit;
