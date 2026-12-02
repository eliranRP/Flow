-- FLOW-1385. Depreciation tracking: fixed assets that post their own depreciation. Decision 0274.
--
-- A fixed asset (a rental building, an improvement, an appliance) is depreciated by a schedule of
-- monthly rows, like a prepaid schedule (0233): each due month posts a journal entry that debits a
-- depreciation expense category on the asset's project and credits Accumulated depreciation. The
-- methods are the US tax ones (the owner, 2026-12-02):
--   residential_rental   27.5 years, straight-line, mid-month (IRS Pub 946 Table A-6)
--   nonresidential_real  39 years, straight-line, mid-month (Table A-7a)
--   macrs_3, macrs_5, macrs_7  200% declining balance, half-year (Table A-1)
--   macrs_15             150% declining balance, half-year (Table A-1; land improvements)
--   straight_line        a life the person gives, full months from the month placed in service
-- The amounts are the exact fractions (the tables' percentages for MACRS), spread over the months
-- and rounded so the months add up to the depreciable basis to the cent. Mid-quarter convention,
-- bonus depreciation and section 179 are out of scope.
--
-- Depreciation already booked (by hand, before Flow posts) is adopted: prior_depreciation_minor
-- through prior_through stands for the months up to that date, which post nothing, and what remains
-- is spread over the later months. Changes touch only the months not posted yet. A disposal stops the
-- schedule in its month (half a month for the mid-month classes; half the year for MACRS, none in the
-- year placed in service) and reports the adjusted basis, the gain or loss and the recapture.
--
-- A posted month's entry is locked like a prepaid entry (private.prepaid_line_held): only the
-- depreciation tools change it. The books-closed date blocks posting, changing or removing a month on
-- or before it, and a close waits for the due months to post. MCP: create_fixed_asset,
-- update_fixed_asset, dispose_fixed_asset, delete_fixed_asset (idempotency key, owner or editor,
-- undo), list_fixed_assets and get_fixed_asset (any member). A daily job posts what is due.

begin;

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- ---------------------------------------------------------------------------
-- 1. The tables.
-- ---------------------------------------------------------------------------
create table public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  project_id uuid,
  name text not null check (char_length(name) between 1 and 120),
  asset_class text not null check (asset_class in (
    'residential_rental', 'nonresidential_real', 'macrs_3', 'macrs_5', 'macrs_7', 'macrs_15', 'straight_line')),
  recovery_years numeric(4, 1) not null check (recovery_years between 1 and 50),
  placed_in_service date not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  cost_basis_minor bigint not null check (cost_basis_minor > 0),
  land_minor bigint not null default 0 check (land_minor >= 0),
  salvage_minor bigint not null default 0 check (salvage_minor >= 0),
  expense_category_id uuid not null,
  accum_account_id uuid not null,
  prior_depreciation_minor bigint not null default 0 check (prior_depreciation_minor >= 0),
  prior_through date,
  disposed_on date,
  disposal_kind text check (disposal_kind in ('sold', 'retired')),
  disposal_proceeds_minor bigint check (disposal_proceeds_minor >= 0),
  description text check (description is null or char_length(description) between 1 and 500),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint fixed_assets_company_id_id_key unique (company_id, id),
  constraint fixed_assets_project_fkey foreign key (company_id, project_id)
    references public.projects (company_id, id) on delete set null (project_id),
  constraint fixed_assets_category_fkey foreign key (company_id, expense_category_id)
    references public.categories (company_id, id),
  constraint fixed_assets_account_fkey foreign key (company_id, accum_account_id)
    references public.accounts (company_id, id),
  constraint fixed_assets_depreciable check (land_minor + salvage_minor < cost_basis_minor),
  constraint fixed_assets_salvage check (salvage_minor = 0 or asset_class = 'straight_line'),
  constraint fixed_assets_prior check ((prior_depreciation_minor = 0) = (prior_through is null)),
  constraint fixed_assets_disposed check ((disposed_on is null) = (disposal_kind is null)
    and (disposal_proceeds_minor is null or disposed_on is not null))
);

comment on table public.fixed_assets is
  'FLOW-1385 (decision 0274): a depreciable asset. Its monthly depreciation is public.depreciation_rows, posted as journal entries (expense category to accum_account_id). Written only by the depreciation MCP tools.';

create table public.depreciation_rows (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  asset_id uuid not null,
  seq integer not null check (seq between 1 and 1000),
  period date not null check (extract(day from period) = 1),
  due_date date not null,
  amount_minor bigint not null check (amount_minor > 0),
  kind text not null default 'depreciation' check (kind in ('depreciation', 'prior')),
  entry_id uuid,
  constraint depreciation_rows_one_seq unique (company_id, asset_id, seq),
  constraint depreciation_rows_asset_fkey foreign key (company_id, asset_id)
    references public.fixed_assets (company_id, id) on delete cascade,
  constraint depreciation_rows_entry_fkey foreign key (company_id, entry_id)
    references public.transactions (company_id, id) on delete set null (entry_id),
  constraint depreciation_rows_prior_unposted check (kind = 'depreciation' or entry_id is null)
);

comment on table public.depreciation_rows is
  'FLOW-1385: one month of a fixed asset''s depreciation. kind prior: booked before Flow posted (never posted here). A depreciation row is on the books only through its journal entry (entry_id).';

create index fixed_assets_project_idx on public.fixed_assets (company_id, project_id);
create index fixed_assets_category_idx on public.fixed_assets (company_id, expense_category_id);
create index fixed_assets_account_idx on public.fixed_assets (company_id, accum_account_id);
create index fixed_assets_created_by_idx on public.fixed_assets (created_by) where created_by is not null;
create index depreciation_rows_entry_idx on public.depreciation_rows (company_id, entry_id) where entry_id is not null;
create index depreciation_rows_due_idx on public.depreciation_rows (due_date) where entry_id is null and kind = 'depreciation';

alter table public.fixed_assets enable row level security;
alter table public.depreciation_rows enable row level security;
create policy fixed_assets_select on public.fixed_assets
  for select to authenticated using (company_id = (select private.readable_company_id()));
create policy depreciation_rows_select on public.depreciation_rows
  for select to authenticated using (company_id = (select private.readable_company_id()));
revoke all on public.fixed_assets, public.depreciation_rows from public, anon, authenticated;
grant select on public.fixed_assets, public.depreciation_rows to authenticated;

create trigger fixed_assets_audit
  after insert or update or delete on public.fixed_assets
  for each row execute function private.audit_row();
create trigger depreciation_rows_audit
  after insert or update or delete on public.depreciation_rows
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------------
-- 2. The schedule.
-- ---------------------------------------------------------------------------
-- The recovery period of a class (the person's for straight_line).
create function private.fa_years(p_class text, p_years numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_class
    when 'residential_rental' then 27.5
    when 'nonresidential_real' then 39
    when 'macrs_3' then 3
    when 'macrs_5' then 5
    when 'macrs_7' then 7
    when 'macrs_15' then 15
    else p_years
  end;
$$;

-- The base schedule: p_amount spread over the months from the month placed in service, by the class's
-- method, cut at a disposal. Each month's amount is the rounded cumulative share less the months
-- before, so the months add up exactly. Months of 0 are left out; seq keeps the month's place.
create function private.fa_base(p_class text, p_years numeric, p_pis date, p_amount bigint, p_disposed date)
returns table (seq integer, period date, amount bigint)
language plpgsql
immutable
set search_path = ''
as $$
declare
  start_m date := date_trunc('month', p_pis)::date;
  w numeric[] := '{}';
  pct numeric[];
  n integer;
  full_total numeric;
  first_months integer;
  y integer;
  k integer;
  m_in_year integer;
  disp_k integer;
  disp_y integer;
  disp_first integer;
  disp_count integer;
  cum numeric := 0;
  prev bigint := 0;
  cur bigint;
begin
  if p_class in ('residential_rental', 'nonresidential_real') then
    n := (private.fa_years(p_class, p_years) * 12)::integer;
    w := array_fill(1::numeric, array[n + 1]);
    w[1] := 0.5;
    w[n + 1] := 0.5;
    full_total := n;
  elsif p_class = 'straight_line' then
    n := round(p_years * 12)::integer;
    w := array_fill(1::numeric, array[n]);
    full_total := n;
  else
    pct := case p_class
      when 'macrs_3' then array[33.33, 44.45, 14.81, 7.41]
      when 'macrs_5' then array[20.00, 32.00, 19.20, 11.52, 11.52, 5.76]
      when 'macrs_7' then array[14.29, 24.49, 17.49, 12.49, 8.93, 8.92, 8.93, 4.46]
      when 'macrs_15' then array[5.00, 9.50, 8.55, 7.70, 6.93, 6.23, 5.90, 5.90, 5.91, 5.90, 5.91, 5.90, 5.91, 5.90, 5.91, 2.95]
    end::numeric[];
    first_months := 13 - extract(month from start_m)::integer;
    for y in 1 .. array_length(pct, 1) loop
      m_in_year := case when y = 1 then first_months else 12 end;
      for k in 1 .. m_in_year loop
        w := w || (pct[y] / m_in_year);
      end loop;
    end loop;
    full_total := 100;
  end if;

  if p_disposed is not null then
    disp_k := ((extract(year from p_disposed) - extract(year from start_m)) * 12
      + extract(month from p_disposed) - extract(month from start_m))::integer + 1;
    if disp_k < 1 then
      w := '{}';
    elsif disp_k <= array_length(w, 1) then
      w := w[1:disp_k];
      if p_class in ('residential_rental', 'nonresidential_real') then
        -- Mid-month: half the month of disposal; nothing when placed in service the same month.
        w[disp_k] := case when disp_k = 1 then 0 else 0.5 end;
      elsif p_class like 'macrs_%' then
        -- Half-year: half the year's depreciation in the year of disposal, none in the first year.
        disp_y := (extract(year from p_disposed) - extract(year from start_m))::integer + 1;
        disp_first := case when disp_y = 1 then 1 else first_months + (disp_y - 2) * 12 + 1 end;
        disp_count := disp_k - disp_first + 1;
        for k in disp_first .. disp_k loop
          w[k] := case when disp_y = 1 then 0 else pct[disp_y] / 2 / disp_count end;
        end loop;
      end if;
    end if;
  end if;

  for k in 1 .. coalesce(array_length(w, 1), 0) loop
    cum := cum + w[k];
    cur := round(p_amount * cum / full_total);
    if cur - prev > 0 then
      seq := k;
      period := (start_m + make_interval(months => k - 1))::date;
      amount := cur - prev;
      return next;
    end if;
    prev := cur;
  end loop;
end;
$$;

-- Spreads p_total over p_weights (bigints) by the rounded cumulative share; zeros stay zero.
create function private.fa_spread(p_total bigint, p_weights bigint[])
returns bigint[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  total numeric := 0;
  cum numeric := 0;
  prev bigint := 0;
  cur bigint;
  out bigint[] := '{}';
  k integer;
begin
  for k in 1 .. coalesce(array_length(p_weights, 1), 0) loop
    total := total + p_weights[k];
  end loop;
  for k in 1 .. coalesce(array_length(p_weights, 1), 0) loop
    if total = 0 then
      out := out || 0::bigint;
      continue;
    end if;
    cum := cum + p_weights[k];
    cur := round(p_total * cum / total);
    out := out || (cur - prev);
    prev := cur;
  end loop;
  return out;
end;
$$;

-- The rows an asset should have: the base schedule, its months through prior_through as prior rows
-- adding up to prior_depreciation_minor, the posted months as they were posted, and what remains of
-- the base total spread over the months not posted, in the base's proportions. Each element:
-- { seq, period, due_date, amount_minor, kind }.
create function private.fa_plan(p_company uuid, p_asset uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.fixed_assets%rowtype;
  base_seq integer[];
  base_period date[];
  base_amt bigint[];
  posted jsonb;
  target bigint;
  fixed bigint := 0;
  rem bigint;
  -- A disposal changes the months from here on, posted or not: its month (straight-line), or its year
  -- (MACRS, half the year's depreciation). Those posted months are posted again if their amount moves.
  affected date;
  prior_idx integer[] := '{}';
  free_idx integer[] := '{}';
  prior_w bigint[] := '{}';
  free_w bigint[] := '{}';
  prior_out bigint[];
  free_out bigint[];
  out jsonb := '[]'::jsonb;
  k integer;
  i integer;
  amt bigint;
begin
  select * into a from public.fixed_assets x where x.company_id = p_company and x.id = p_asset;
  if not found then
    return '[]'::jsonb;
  end if;
  affected := case
    when a.disposed_on is null then null
    when a.asset_class like 'macrs_%' then greatest(date_trunc('year', a.disposed_on)::date, date_trunc('month', a.placed_in_service)::date)
    else date_trunc('month', a.disposed_on)::date end;
  select coalesce(jsonb_object_agg(r.seq::text, r.amount_minor), '{}'::jsonb) into posted
  from public.depreciation_rows r
  where r.company_id = p_company and r.asset_id = p_asset and r.kind = 'depreciation' and r.entry_id is not null;

  -- The base schedule, plus every posted month it no longer has (a smaller basis leaves months out):
  -- those stay posted and count, unless a disposal's window takes them.
  with b as (
    select x.seq, x.period, x.amount from private.fa_base(a.asset_class, a.recovery_years, a.placed_in_service,
      a.cost_basis_minor - a.land_minor - a.salvage_minor, a.disposed_on) x
  ), u as (
    select b.seq, b.period, b.amount from b
    union all
    select r.seq, r.period, 0::bigint from public.depreciation_rows r
    where r.company_id = p_company and r.asset_id = p_asset and r.kind = 'depreciation' and r.entry_id is not null
      and (affected is null or r.period < affected)
      and not exists (select 1 from b where b.seq = r.seq)
  )
  select coalesce(array_agg(u.seq order by u.seq), '{}'), coalesce(array_agg(u.period order by u.seq), '{}'),
    coalesce(array_agg(u.amount order by u.seq), '{}')
  into base_seq, base_period, base_amt
  from u;
  target := coalesce((select sum(v) from unnest(base_amt) v), 0);

  for k in 1 .. coalesce(array_length(base_seq, 1), 0) loop
    if posted ? base_seq[k]::text and (affected is null or base_period[k] < affected) then
      if a.prior_through is not null and base_period[k] <= a.prior_through then
        raise exception 'depreciation is already posted through prior_through';
      end if;
      fixed := fixed + (posted ->> base_seq[k]::text)::bigint;
    elsif a.prior_through is not null and base_period[k] <= a.prior_through then
      prior_idx := prior_idx || k;
      prior_w := prior_w || base_amt[k];
    else
      free_idx := free_idx || k;
      free_w := free_w || base_amt[k];
    end if;
  end loop;

  if a.prior_depreciation_minor > 0 and coalesce((select sum(v) from unnest(prior_w) v), 0) = 0 then
    raise exception 'prior_through is before the first month of depreciation';
  end if;
  prior_out := private.fa_spread(a.prior_depreciation_minor, prior_w);
  rem := target - a.prior_depreciation_minor - fixed;
  if rem < 0 then
    raise exception 'depreciation already posted is above the new basis';
  end if;
  if rem > 0 and coalesce((select sum(v) from unnest(free_w) v), 0) = 0 then
    raise exception 'every month is posted: add the change as its own asset';
  end if;
  free_out := private.fa_spread(rem, free_w);

  for k in 1 .. coalesce(array_length(base_seq, 1), 0) loop
    amt := null;
    if k = any(prior_idx) then
      i := array_position(prior_idx, k);
      amt := prior_out[i];
      if amt > 0 then
        out := out || jsonb_build_object('seq', base_seq[k], 'period', base_period[k],
          'due_date', (base_period[k] + interval '1 month' - interval '1 day')::date,
          'amount_minor', amt, 'kind', 'prior');
      end if;
      continue;
    end if;
    if posted ? base_seq[k]::text and (affected is null or base_period[k] < affected) then
      amt := (posted ->> base_seq[k]::text)::bigint;
    else
      amt := free_out[array_position(free_idx, k)];
    end if;
    if amt > 0 then
      out := out || jsonb_build_object('seq', base_seq[k], 'period', base_period[k],
        'due_date', (base_period[k] + interval '1 month' - interval '1 day')::date,
        'amount_minor', amt, 'kind', 'depreciation');
    end if;
  end loop;
  return out;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Posting and keeping the rows in step.
-- ---------------------------------------------------------------------------
create function private.fa_post_row(p_row uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.depreciation_rows%rowtype;
  a public.fixed_assets%rowtype;
  expense_account uuid;
  suffix text;
  rid uuid;
  prev text := current_setting('flow.prepaid_apply', true);
begin
  select * into r from public.depreciation_rows x
  where x.id = p_row and x.entry_id is null and x.kind = 'depreciation' for update;
  if not found then
    return null;
  end if;
  select * into a from public.fixed_assets x where x.company_id = r.company_id and x.id = r.asset_id;
  select ac.id into expense_account from public.accounts ac
  where ac.company_id = a.company_id and ac.category_id = a.expense_category_id;
  suffix := ' · ' || to_char(r.period, 'YYYY-MM');
  perform set_config('flow.prepaid_apply', 'on', true);
  select j.line_id into rid from private.post_journal_entry(
    a.company_id, r.due_date, a.currency,
    left('Depreciation · ' || a.name, 120 - char_length(suffix)) || suffix,
    left('dep:' || a.id::text || ':' || r.seq, 60),
    jsonb_build_array(
      jsonb_build_object('account_id', expense_account, 'amount_minor', r.amount_minor, 'project_id', a.project_id),
      jsonb_build_object('account_id', a.accum_account_id, 'amount_minor', -r.amount_minor, 'project_id', a.project_id)
    )
  ) j;
  update public.depreciation_rows x set entry_id = rid where x.id = r.id;
  perform set_config('flow.prepaid_apply', coalesce(prev, ''), true);
  return rid;
end;
$$;

create function private.fa_closed_reason(p_closed date)
returns text
language sql
immutable
set search_path = ''
as $$ select 'the books are closed through ' || to_char(p_closed, 'YYYY-MM-DD'); $$;

-- Posts every depreciation row due on or before p_today, of one asset (a write: a row in a closed
-- period raises) or of all (the daily job: a closed row waits, a locked or failing row is skipped).
create function private.depreciation_post_due(p_today date default current_date, p_asset uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  posted integer := 0;
begin
  for r in
    select x.id, x.due_date, c.books_closed_through as closed
    from public.depreciation_rows x
    join public.companies c on c.id = x.company_id
    where x.entry_id is null and x.kind = 'depreciation' and x.due_date <= p_today
      and (p_asset is null or x.asset_id = p_asset)
    order by x.due_date, x.company_id, x.asset_id, x.seq
    for update of x skip locked
  loop
    if r.closed is not null and r.due_date <= r.closed then
      if p_asset is not null then
        raise exception '%', private.fa_closed_reason(r.closed);
      end if;
      continue;
    end if;
    if p_asset is not null then
      perform private.fa_post_row(r.id);
    else
      begin
        perform private.fa_post_row(r.id);
      exception
        when deadlock_detected or lock_not_available or serialization_failure then
          continue;
        when others then
          raise warning 'flow-depreciation-post: row % not posted: %', r.id, sqlerrm;
          continue;
      end;
    end if;
    posted := posted + 1;
  end loop;
  return posted;
end;
$$;

-- Makes an asset's rows read as its plan: a row the plan no longer has goes (a posted one's entry
-- with it; refused on or before the books-closed date), a row it lacks is added. Then posts what is
-- due. Returns the number of entries removed.
create function private.fa_sync(p_company uuid, p_asset uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan jsonb := private.fa_plan(p_company, p_asset);
  closed date;
  r record;
  removed integer := 0;
  prev text := current_setting('flow.prepaid_apply', true);
begin
  perform set_config('flow.prepaid_apply', 'on', true);
  select c.books_closed_through into closed from public.companies c where c.id = p_company;
  for r in
    select x.id, x.entry_id, x.due_date from public.depreciation_rows x
    where x.company_id = p_company and x.asset_id = p_asset
      and not exists (
        select 1 from jsonb_array_elements(plan) t
        where (t ->> 'seq')::integer = x.seq and (t ->> 'amount_minor')::bigint = x.amount_minor
          and t ->> 'kind' = x.kind and (t ->> 'period')::date = x.period)
    order by x.seq
    for update of x
  loop
    if r.entry_id is not null then
      if closed is not null and r.due_date <= closed then
        raise exception '%', private.fa_closed_reason(closed);
      end if;
      delete from public.transactions t where t.company_id = p_company and t.id = r.entry_id;
      removed := removed + 1;
    end if;
    delete from public.depreciation_rows x where x.id = r.id;
  end loop;
  insert into public.depreciation_rows (company_id, asset_id, seq, period, due_date, amount_minor, kind)
  select p_company, p_asset, (t ->> 'seq')::integer, (t ->> 'period')::date, (t ->> 'due_date')::date,
    (t ->> 'amount_minor')::bigint, t ->> 'kind'
  from jsonb_array_elements(plan) t
  where not exists (
    select 1 from public.depreciation_rows x
    where x.company_id = p_company and x.asset_id = p_asset and x.seq = (t ->> 'seq')::integer);
  perform private.depreciation_post_due(current_date, p_asset);
  perform set_config('flow.prepaid_apply', coalesce(prev, ''), true);
  return removed;
end;
$$;

-- An asset as the tools show it; p_rows adds its months.
create function private.fa_json(p_company uuid, p_asset uuid, p_rows boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select x.* from public.fixed_assets x where x.company_id = p_company and x.id = p_asset
  ), r as (
    select
      coalesce(sum(d.amount_minor) filter (where d.kind = 'prior'), 0) as prior_minor,
      coalesce(sum(d.amount_minor) filter (where d.kind = 'depreciation' and d.entry_id is not null), 0) as posted_minor,
      coalesce(sum(d.amount_minor) filter (where d.kind = 'depreciation' and d.entry_id is null), 0) as planned_minor,
      min(d.due_date) filter (where d.kind = 'depreciation' and d.entry_id is null) as next_date,
      max(d.period) as last_period,
      count(*) filter (where d.kind = 'depreciation' and d.entry_id is not null) as months_posted
    from public.depreciation_rows d where d.company_id = p_company and d.asset_id = p_asset
  )
  select jsonb_build_object(
    'asset_id', a.id,
    'name', a.name,
    'description', a.description,
    'project_id', a.project_id,
    'project_name', (select p.name from public.projects p where p.company_id = a.company_id and p.id = a.project_id),
    'asset_class', a.asset_class,
    'method', case
      when a.asset_class in ('residential_rental', 'nonresidential_real') then 'straight_line_mid_month'
      when a.asset_class = 'macrs_15' then 'macrs_150db_half_year'
      when a.asset_class like 'macrs_%' then 'macrs_200db_half_year'
      else 'straight_line' end,
    'recovery_years', a.recovery_years,
    'placed_in_service', a.placed_in_service,
    'currency', a.currency,
    'cost_basis_minor', a.cost_basis_minor,
    'land_minor', a.land_minor,
    'salvage_minor', a.salvage_minor,
    'depreciable_minor', a.cost_basis_minor - a.land_minor - a.salvage_minor,
    'expense_category_id', a.expense_category_id,
    'expense_category_name', (select c.name from public.categories c where c.company_id = a.company_id and c.id = a.expense_category_id),
    'accum_account_id', a.accum_account_id,
    'prior_depreciation_minor', a.prior_depreciation_minor,
    'prior_through', a.prior_through,
    'posted_minor', r.posted_minor,
    'planned_minor', r.planned_minor,
    'accumulated_minor', r.prior_minor + r.posted_minor,
    'net_book_value_minor', a.cost_basis_minor - r.prior_minor - r.posted_minor,
    'months_posted', r.months_posted,
    'next_date', r.next_date,
    'last_period', r.last_period,
    'status', case
      when a.disposed_on is not null then 'disposed'
      when r.planned_minor = 0 then 'fully_depreciated'
      else 'active' end,
    'disposed_on', a.disposed_on,
    'disposal_kind', a.disposal_kind,
    'disposal_proceeds_minor', a.disposal_proceeds_minor,
    'created_at', a.created_at,
    -- Depreciation credited by hand to this account and project after prior_through (or since the
    -- asset was placed in service), in no schedule: it would count twice next to this one.
    'unadopted_manual_minor', coalesce((
      select -sum(l.amount_minor) from public.legs l
      join public.transactions t on t.id = l.transaction_id and t.company_id = l.company_id
        and t.removed_at is null and t.line_status = 'posted'
      where l.company_id = a.company_id and l.account_id = a.accum_account_id and not l.draft
        and l.project_id is not distinct from a.project_id
        and t.doc_date > coalesce(a.prior_through, a.placed_in_service - 1)
        and not exists (select 1 from public.depreciation_rows d where d.company_id = l.company_id and d.entry_id = l.transaction_id)
    ), 0)
  ) || case when p_rows then jsonb_build_object('rows', coalesce((
      select jsonb_agg(jsonb_build_object('seq', d.seq, 'period', to_char(d.period, 'YYYY-MM'), 'due_date', d.due_date,
          'amount_minor', d.amount_minor, 'kind', d.kind,
          'state', case when d.kind = 'prior' then 'prior' when d.entry_id is null then 'planned' else 'posted' end,
          'entry_id', d.entry_id) order by d.seq)
      from public.depreciation_rows d where d.company_id = p_company and d.asset_id = p_asset), '[]'::jsonb))
    else '{}'::jsonb end
  from a, r;
$$;

-- What a disposal means for tax: the adjusted basis (cost less all depreciation, posted or due through
-- the disposal), the gain or loss against the proceeds, and the depreciation that gain recaptures
-- (unrecaptured section 1250 gain for real property, section 1245 ordinary income otherwise).
create function private.fa_disposal(p_company uuid, p_asset uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select x.* from public.fixed_assets x where x.company_id = p_company and x.id = p_asset
  ), t as (
    select coalesce(sum(d.amount_minor), 0) as dep
    from public.depreciation_rows d where d.company_id = p_company and d.asset_id = p_asset
  )
  select case when a.disposed_on is null then null else jsonb_build_object(
    'disposed_on', a.disposed_on,
    'kind', a.disposal_kind,
    'proceeds_minor', a.disposal_proceeds_minor,
    'depreciation_taken_minor', t.dep,
    'adjusted_basis_minor', a.cost_basis_minor - t.dep,
    'gain_minor', a.disposal_proceeds_minor - (a.cost_basis_minor - t.dep),
    'recapture_kind', case when a.asset_class in ('residential_rental', 'nonresidential_real')
      then 'unrecaptured_section_1250' else 'section_1245' end,
    'recapture_minor', least(greatest(a.disposal_proceeds_minor - (a.cost_basis_minor - t.dep), 0), t.dep)
  ) end
  from a, t;
$$;

-- An asset as a write leaves it, to compare and put back.
create function private.fa_snapshot(p_company uuid, p_asset uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'asset', (select to_jsonb(x) from public.fixed_assets x where x.company_id = p_company and x.id = p_asset),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('seq', d.seq, 'period', d.period, 'amount_minor', d.amount_minor,
          'kind', d.kind, 'posted', d.entry_id is not null) order by d.seq)
      from public.depreciation_rows d where d.company_id = p_company and d.asset_id = p_asset), '[]'::jsonb)
  );
$$;

-- Makes an asset read as a snapshot's asset: removed (with its entries) when the snapshot has none,
-- else written as it says and its rows synced. Returns the entries removed.
create function private.fa_apply(p_company uuid, p_asset uuid, p_target jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  closed date;
  r record;
  removed integer := 0;
  prev text := current_setting('flow.prepaid_apply', true);
begin
  perform set_config('flow.prepaid_apply', 'on', true);
  if p_target -> 'asset' is null or p_target -> 'asset' = 'null'::jsonb then
    select c.books_closed_through into closed from public.companies c where c.id = p_company;
    for r in
      select x.entry_id, x.due_date from public.depreciation_rows x
      where x.company_id = p_company and x.asset_id = p_asset and x.entry_id is not null
      for update of x
    loop
      if closed is not null and r.due_date <= closed then
        raise exception '%', private.fa_closed_reason(closed);
      end if;
      delete from public.transactions t where t.company_id = p_company and t.id = r.entry_id;
      removed := removed + 1;
    end loop;
    delete from public.fixed_assets x where x.company_id = p_company and x.id = p_asset;
  else
    insert into public.fixed_assets
    select (jsonb_populate_record(null::public.fixed_assets, p_target -> 'asset')).*
    on conflict (id) do update set
      project_id = excluded.project_id,
      name = excluded.name,
      asset_class = excluded.asset_class,
      recovery_years = excluded.recovery_years,
      placed_in_service = excluded.placed_in_service,
      currency = excluded.currency,
      cost_basis_minor = excluded.cost_basis_minor,
      land_minor = excluded.land_minor,
      salvage_minor = excluded.salvage_minor,
      expense_category_id = excluded.expense_category_id,
      accum_account_id = excluded.accum_account_id,
      prior_depreciation_minor = excluded.prior_depreciation_minor,
      prior_through = excluded.prior_through,
      disposed_on = excluded.disposed_on,
      disposal_kind = excluded.disposal_kind,
      disposal_proceeds_minor = excluded.disposal_proceeds_minor,
      description = excluded.description;
    -- A month whose amount the snapshot holds differently (a disposal undone re-posted it) goes, so
    -- the sync plans it again from the asset and posts it at its own amount.
    select c.books_closed_through into closed from public.companies c where c.id = p_company;
    for r in
      select x.id, x.entry_id, x.due_date from public.depreciation_rows x
      where x.company_id = p_company and x.asset_id = p_asset
        and exists (select 1 from jsonb_array_elements(p_target -> 'rows') t
                    where (t ->> 'seq')::integer = x.seq
                      and ((t ->> 'amount_minor')::bigint <> x.amount_minor or t ->> 'kind' <> x.kind))
      for update of x
    loop
      if r.entry_id is not null then
        if closed is not null and r.due_date <= closed then
          raise exception '%', private.fa_closed_reason(closed);
        end if;
        delete from public.transactions t where t.company_id = p_company and t.id = r.entry_id;
        removed := removed + 1;
      end if;
      delete from public.depreciation_rows x where x.id = r.id;
    end loop;
    removed := removed + private.fa_sync(p_company, p_asset);
  end if;
  perform set_config('flow.prepaid_apply', coalesce(prev, ''), true);
  return removed;
end;
$$;

create function private.undo_fixed_asset_write(p_company uuid, p_write private.mcp_writes)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := (p_write.prior ->> 'asset_id')::uuid;
begin
  perform 1 from public.companies c where c.id = p_company for share;
  perform 1 from public.fixed_assets x where x.company_id = p_company and x.id = aid for update;
  if private.fa_snapshot(p_company, aid) is distinct from p_write.prior -> 'after' then
    return private.mcp_error('conflict', 'conflict');
  end if;
  perform private.fa_apply(p_company, aid, p_write.prior -> 'before');
  update private.mcp_writes set undone_at = clock_timestamp() where id = p_write.id and undone_at is null;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('kind', p_write.kind, 'id', aid));
end;
$$;

-- The expense category: the one named, or "Depreciation" (made when missing).
create function private.fa_expense_category(p_company uuid, p_category uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
begin
  if p_category is not null then
    perform private.prepaid_expense_category(p_company, p_category);
    return p_category;
  end if;
  select c.id into cid from public.categories c
  where c.company_id = p_company and c.kind = 'expense' and lower(c.name) = 'depreciation'
    and not c.excluded_from_pnl
  limit 1;
  if cid is null then
    insert into public.categories (company_id, name, kind, sort_order)
    values (p_company, 'Depreciation', 'expense',
      coalesce((select max(c.sort_order) from public.categories c where c.company_id = p_company), 0) + 1)
    returning id into cid;
  end if;
  return cid;
end;
$$;

-- The common checks of an asset's fields; raises the refusal.
create function private.fa_check(p_company uuid, a public.fixed_assets)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if a.placed_in_service > current_date then
    raise exception 'placed_in_service is after today';
  end if;
  if a.project_id is not null
    and not exists (select 1 from public.projects p where p.company_id = p_company and p.id = a.project_id)
  then
    raise exception 'project not found';
  end if;
  if a.land_minor + a.salvage_minor >= a.cost_basis_minor then
    raise exception 'land and salvage must be below the cost basis';
  end if;
  if a.salvage_minor > 0 and a.asset_class <> 'straight_line' then
    raise exception 'salvage is only for straight_line';
  end if;
  if a.prior_through is not null and a.prior_through > current_date then
    raise exception 'prior_through is after today';
  end if;
  if a.prior_through is not null and a.prior_through < a.placed_in_service then
    raise exception 'prior_through is before placed_in_service';
  end if;
  if a.prior_depreciation_minor > a.cost_basis_minor - a.land_minor - a.salvage_minor then
    raise exception 'prior depreciation is above the depreciable basis';
  end if;
  if a.disposed_on is not null and (a.disposed_on < a.placed_in_service or a.disposed_on > current_date) then
    raise exception 'disposed_on must be between placed_in_service and today';
  end if;
  if a.disposed_on is not null and a.prior_through is not null and a.prior_through > a.disposed_on then
    raise exception 'prior_through is after disposed_on';
  end if;
end;
$$;

revoke all on function private.fa_years(text, numeric) from public, anon, authenticated;
revoke all on function private.fa_base(text, numeric, date, bigint, date) from public, anon, authenticated;
revoke all on function private.fa_spread(bigint, bigint[]) from public, anon, authenticated;
revoke all on function private.fa_plan(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fa_post_row(uuid) from public, anon, authenticated;
revoke all on function private.fa_closed_reason(date) from public, anon, authenticated;
revoke all on function private.depreciation_post_due(date, uuid) from public, anon, authenticated;
revoke all on function private.fa_sync(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fa_json(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function private.fa_disposal(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fa_snapshot(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fa_apply(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.undo_fixed_asset_write(uuid, private.mcp_writes) from public, anon, authenticated;
revoke all on function private.fa_expense_category(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fa_check(uuid, public.fixed_assets) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. A posted month's entry is locked like a prepaid entry; reversal and close respect it.
-- ---------------------------------------------------------------------------
do $held$
declare
  def text;
  anchor constant text := $a$    when exists (select 1 from public.prepaid_rows r where r.company_id = p_company and r.entry_id = p_txn)
      then 'the entry belongs to a prepaid schedule'$a$;
begin
  def := pg_get_functiondef('private.prepaid_line_held(uuid,uuid)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'prepaid_line_held is not the expected definition';
  end if;
  execute replace(def, anchor, anchor || $n$
    -- FLOW-1385: a fixed asset's posted month.
    when exists (select 1 from public.depreciation_rows r where r.company_id = p_company and r.entry_id = p_txn)
      then 'the entry belongs to a depreciation schedule'$n$);

  def := pg_get_functiondef('public.mcp_reverse_journal_entry(text,uuid,date,text)'::regprocedure);
  if pg_temp.anchor_count(def, $a$    response := private.mcp_refused('the entry belongs to a prepaid schedule');$a$) <> 1 then
    raise exception 'mcp_reverse_journal_entry is not the expected definition';
  end if;
  execute replace(def, $a$    response := private.mcp_refused('the entry belongs to a prepaid schedule');$a$,
    $n$    response := private.mcp_refused('the entry belongs to a prepaid schedule');
  elsif exists (select 1 from public.depreciation_rows r where r.company_id = cid and r.entry_id = t.id) then
    response := private.mcp_refused('the entry belongs to a depreciation schedule');$n$);

  def := pg_get_functiondef('public.mcp_set_books_closed_through(text,date,text)'::regprocedure);
  if pg_temp.anchor_count(def, $a$      raise exception 'post the due prepaid rows first';
    end if;$a$) <> 1 then
    raise exception 'mcp_set_books_closed_through is not the expected definition';
  end if;
  execute replace(def, $a$      raise exception 'post the due prepaid rows first';
    end if;$a$, $n$      raise exception 'post the due prepaid rows first';
    end if;
    -- FLOW-1385: a close waits for the due depreciation months too.
    if p_date is not null and exists (
      select 1 from public.depreciation_rows r
      where r.company_id = cid and r.kind = 'depreciation' and r.entry_id is null and r.due_date <= p_date
    ) then
      raise exception 'post the due depreciation first';
    end if;$n$);
end
$held$;

-- ---------------------------------------------------------------------------
-- 5. The MCP tools.
-- ---------------------------------------------------------------------------
create function public.mcp_create_fixed_asset(
  p_idempotency_key text,
  p_name text,
  p_asset_class text,
  p_placed_in_service date,
  p_cost_basis_minor bigint,
  p_project_id uuid default null,
  p_land_minor bigint default 0,
  p_salvage_minor bigint default 0,
  p_recovery_years numeric default null,
  p_expense_category_id uuid default null,
  p_prior_depreciation_minor bigint default 0,
  p_prior_through date default null,
  p_currency text default null,
  p_description text default null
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
  aid uuid := gen_random_uuid();
  a public.fixed_assets%rowtype;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128
    or p_name is null or char_length(btrim(p_name)) not between 1 and 120
    or p_asset_class is null or p_asset_class not in (
      'residential_rental', 'nonresidential_real', 'macrs_3', 'macrs_5', 'macrs_7', 'macrs_15', 'straight_line')
    or p_placed_in_service is null
    or p_cost_basis_minor is null or p_cost_basis_minor <= 0
    or coalesce(p_land_minor, 0) < 0 or coalesce(p_salvage_minor, 0) < 0
    or coalesce(p_prior_depreciation_minor, 0) < 0
    or ((p_asset_class = 'straight_line') <> (p_recovery_years is not null))
    or (p_recovery_years is not null and (p_recovery_years not between 1 and 50 or p_recovery_years * 2 <> round(p_recovery_years * 2)))
    or ((coalesce(p_prior_depreciation_minor, 0) > 0) <> (p_prior_through is not null))
    or (p_currency is not null and p_currency !~ '^[A-Z]{3}$')
    or (p_description is not null and char_length(btrim(p_description)) not between 1 and 500)
  then
    return private.mcp_error('validation', 'validation');
  end if;

  gate := private.mcp_require_writer();
  if gate ->> 'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate ->> 'token_id')::uuid;
  hash := 'fixed_asset_create|' || md5(btrim(p_name)) || '|' || p_asset_class || '|' || p_placed_in_service || '|'
    || p_cost_basis_minor || '|' || coalesce(p_project_id::text, '') || '|' || coalesce(p_land_minor, 0) || '|'
    || coalesce(p_salvage_minor, 0) || '|' || coalesce(p_recovery_years::text, '') || '|'
    || coalesce(p_expense_category_id::text, '') || '|' || coalesce(p_prior_depreciation_minor, 0) || '|'
    || coalesce(p_prior_through::text, '') || '|' || coalesce(p_currency, '') || '|' || md5(coalesce(btrim(p_description), ''));
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior ->> 'state' = 'replay' then
    return prior -> 'response';
  end if;
  if prior ->> 'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  cid := private.current_company_id();
  response := private.mcp_error('refused', 'The write was refused.');
  begin
    perform 1 from public.companies c where c.id = cid for share;
    a.id := aid;
    a.company_id := cid;
    a.project_id := p_project_id;
    a.name := btrim(p_name);
    a.asset_class := p_asset_class;
    a.recovery_years := private.fa_years(p_asset_class, p_recovery_years);
    a.placed_in_service := p_placed_in_service;
    a.currency := coalesce(p_currency, (select c.base_currency from public.companies c where c.id = cid), 'USD');
    a.cost_basis_minor := p_cost_basis_minor;
    a.land_minor := coalesce(p_land_minor, 0);
    a.salvage_minor := coalesce(p_salvage_minor, 0);
    a.prior_depreciation_minor := coalesce(p_prior_depreciation_minor, 0);
    a.prior_through := p_prior_through;
    a.description := nullif(btrim(p_description), '');
    a.created_by := auth.uid();
    a.created_at := now();
    perform private.fa_check(cid, a);
    a.expense_category_id := private.fa_expense_category(cid, p_expense_category_id);
    select ac.id into a.accum_account_id from public.accounts ac
    where ac.company_id = cid and ac.category_id is null and ac.is_system and ac.name = 'Accumulated depreciation';
    insert into public.fixed_assets select a.*;
    perform private.fa_sync(cid, aid);

    insert into private.mcp_writes (token_id, user_id, company_id, kind, prior)
    values (token, auth.uid(), cid, 'fixed_asset_create', jsonb_build_object(
      'asset_id', aid, 'before', jsonb_build_object('asset', null, 'rows', '[]'::jsonb),
      'after', private.fa_snapshot(cid, aid)));
    response := jsonb_build_object('ok', true, 'data', private.fa_json(cid, aid, false)
      || jsonb_build_object('undo_kind', 'fixed_asset_create'));
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      response := private.mcp_refused(sqlerrm);
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

-- Changes an asset. p_changes holds only the fields to change: name, description, project_id,
-- cost_basis_minor, land_minor, salvage_minor, recovery_years, expense_category_id,
-- prior_depreciation_minor, prior_through, and, while nothing is posted, asset_class and
-- placed_in_service. The months already posted stay; what remains is spread again.
create function public.mcp_update_fixed_asset(p_idempotency_key text, p_asset_id uuid, p_changes jsonb)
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
  a public.fixed_assets%rowtype;
  before jsonb;
  k text;
  allowed constant text[] := array['name', 'description', 'project_id', 'cost_basis_minor', 'land_minor',
    'salvage_minor', 'recovery_years', 'expense_category_id', 'prior_depreciation_minor', 'prior_through',
    'asset_class', 'placed_in_service'];
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128
    or p_asset_id is null or p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb
  then
    return private.mcp_error('validation', 'validation');
  end if;
  for k in select jsonb_object_keys(p_changes) loop
    if not k = any(allowed) then
      return private.mcp_error('validation', 'validation');
    end if;
  end loop;

  gate := private.mcp_require_writer();
  if gate ->> 'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate ->> 'token_id')::uuid;
  hash := 'fixed_asset_update|' || p_asset_id || '|' || p_changes::text;
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior ->> 'state' = 'replay' then
    return prior -> 'response';
  end if;
  if prior ->> 'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  cid := private.current_company_id();
  response := private.mcp_error('refused', 'The write was refused.');
  begin
    perform 1 from public.companies c where c.id = cid for share;
    select * into a from public.fixed_assets x where x.company_id = cid and x.id = p_asset_id for update;
    if not found then
      raise exception 'asset not found';
    end if;
    if a.disposed_on is not null then
      raise exception 'the asset is disposed';
    end if;
    if (p_changes ? 'asset_class' or p_changes ? 'placed_in_service') and exists (
      select 1 from public.depreciation_rows d where d.company_id = cid and d.asset_id = a.id and d.entry_id is not null)
    then
      raise exception 'depreciation is already posted';
    end if;
    before := private.fa_snapshot(cid, a.id);
    if p_changes ? 'name' then a.name := btrim(p_changes ->> 'name'); end if;
    if p_changes ? 'description' then a.description := nullif(btrim(p_changes ->> 'description'), ''); end if;
    if p_changes ? 'project_id' then a.project_id := (p_changes ->> 'project_id')::uuid; end if;
    if p_changes ? 'cost_basis_minor' then a.cost_basis_minor := (p_changes ->> 'cost_basis_minor')::bigint; end if;
    if p_changes ? 'land_minor' then a.land_minor := (p_changes ->> 'land_minor')::bigint; end if;
    if p_changes ? 'salvage_minor' then a.salvage_minor := (p_changes ->> 'salvage_minor')::bigint; end if;
    if p_changes ? 'asset_class' then a.asset_class := p_changes ->> 'asset_class'; end if;
    if p_changes ? 'placed_in_service' then a.placed_in_service := (p_changes ->> 'placed_in_service')::date; end if;
    if p_changes ? 'recovery_years' then a.recovery_years := (p_changes ->> 'recovery_years')::numeric; end if;
    a.recovery_years := private.fa_years(a.asset_class, a.recovery_years);
    if p_changes ? 'prior_depreciation_minor' then
      a.prior_depreciation_minor := coalesce((p_changes ->> 'prior_depreciation_minor')::bigint, 0);
    end if;
    if p_changes ? 'prior_through' then a.prior_through := (p_changes ->> 'prior_through')::date; end if;
    if p_changes ? 'expense_category_id' then
      a.expense_category_id := private.fa_expense_category(cid, (p_changes ->> 'expense_category_id')::uuid);
    end if;
    if a.name is null or char_length(a.name) not between 1 and 120
      or a.cost_basis_minor is null or a.cost_basis_minor <= 0 or a.land_minor is null or a.land_minor < 0
      or a.salvage_minor is null or a.salvage_minor < 0
      or a.asset_class not in ('residential_rental', 'nonresidential_real', 'macrs_3', 'macrs_5', 'macrs_7', 'macrs_15', 'straight_line')
      or a.recovery_years is null or a.recovery_years not between 1 and 50
      or ((a.prior_depreciation_minor > 0) <> (a.prior_through is not null))
    then
      raise exception 'validation';
    end if;
    perform private.fa_check(cid, a);
    -- Months already posted with a project or category that changes stay as they were posted.
    update public.fixed_assets x set
      name = a.name, description = a.description, project_id = a.project_id,
      cost_basis_minor = a.cost_basis_minor, land_minor = a.land_minor, salvage_minor = a.salvage_minor,
      asset_class = a.asset_class, placed_in_service = a.placed_in_service, recovery_years = a.recovery_years,
      prior_depreciation_minor = a.prior_depreciation_minor, prior_through = a.prior_through,
      expense_category_id = a.expense_category_id
    where x.company_id = cid and x.id = a.id;
    perform private.fa_sync(cid, a.id);

    insert into private.mcp_writes (token_id, user_id, company_id, kind, prior)
    values (token, auth.uid(), cid, 'fixed_asset_update', jsonb_build_object(
      'asset_id', a.id, 'before', before, 'after', private.fa_snapshot(cid, a.id)));
    response := jsonb_build_object('ok', true, 'data', private.fa_json(cid, a.id, false)
      || jsonb_build_object('undo_kind', 'fixed_asset_update'));
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      if sqlerrm = 'validation' or sqlstate in ('22P02', '22007', '22008', '22003') then
        response := private.mcp_error('validation', 'validation');
      else
        response := private.mcp_refused(sqlerrm);
      end if;
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

create function public.mcp_dispose_fixed_asset(
  p_idempotency_key text,
  p_asset_id uuid,
  p_disposed_on date,
  p_kind text,
  p_proceeds_minor bigint default null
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
  a public.fixed_assets%rowtype;
  before jsonb;
  removed integer;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128
    or p_asset_id is null or p_disposed_on is null or p_kind is null or p_kind not in ('sold', 'retired')
    or (p_proceeds_minor is not null and p_proceeds_minor < 0)
  then
    return private.mcp_error('validation', 'validation');
  end if;
  gate := private.mcp_require_writer();
  if gate ->> 'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate ->> 'token_id')::uuid;
  hash := 'fixed_asset_dispose|' || p_asset_id || '|' || p_disposed_on || '|' || p_kind || '|' || coalesce(p_proceeds_minor::text, '');
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior ->> 'state' = 'replay' then
    return prior -> 'response';
  end if;
  if prior ->> 'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  cid := private.current_company_id();
  response := private.mcp_error('refused', 'The write was refused.');
  begin
    perform 1 from public.companies c where c.id = cid for share;
    select * into a from public.fixed_assets x where x.company_id = cid and x.id = p_asset_id for update;
    if not found then
      raise exception 'asset not found';
    end if;
    if a.disposed_on is not null then
      raise exception 'the asset is disposed';
    end if;
    before := private.fa_snapshot(cid, a.id);
    a.disposed_on := p_disposed_on;
    a.disposal_kind := p_kind;
    a.disposal_proceeds_minor := p_proceeds_minor;
    perform private.fa_check(cid, a);
    update public.fixed_assets x set disposed_on = a.disposed_on, disposal_kind = a.disposal_kind,
      disposal_proceeds_minor = a.disposal_proceeds_minor
    where x.company_id = cid and x.id = a.id;
    removed := private.fa_sync(cid, a.id);

    insert into private.mcp_writes (token_id, user_id, company_id, kind, prior)
    values (token, auth.uid(), cid, 'fixed_asset_dispose', jsonb_build_object(
      'asset_id', a.id, 'before', before, 'after', private.fa_snapshot(cid, a.id)));
    response := jsonb_build_object('ok', true, 'data', private.fa_json(cid, a.id, false)
      || jsonb_build_object('disposal', private.fa_disposal(cid, a.id), 'entries_replaced', removed,
        'undo_kind', 'fixed_asset_dispose'));
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      response := private.mcp_refused(sqlerrm);
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

create function public.mcp_delete_fixed_asset(p_idempotency_key text, p_asset_id uuid)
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
  before jsonb;
  removed integer;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 128 or p_asset_id is null then
    return private.mcp_error('validation', 'validation');
  end if;
  gate := private.mcp_require_writer();
  if gate ->> 'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate ->> 'token_id')::uuid;
  hash := 'fixed_asset_delete|' || p_asset_id;
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior ->> 'state' = 'replay' then
    return prior -> 'response';
  end if;
  if prior ->> 'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  cid := private.current_company_id();
  response := private.mcp_error('refused', 'The write was refused.');
  begin
    perform 1 from public.companies c where c.id = cid for share;
    perform 1 from public.fixed_assets x where x.company_id = cid and x.id = p_asset_id for update;
    if not found then
      raise exception 'asset not found';
    end if;
    before := private.fa_snapshot(cid, p_asset_id);
    removed := private.fa_apply(cid, p_asset_id, jsonb_build_object('asset', null));
    insert into private.mcp_writes (token_id, user_id, company_id, kind, prior)
    values (token, auth.uid(), cid, 'fixed_asset_delete', jsonb_build_object(
      'asset_id', p_asset_id, 'before', before, 'after', private.fa_snapshot(cid, p_asset_id)));
    response := jsonb_build_object('ok', true, 'data', jsonb_build_object(
      'asset_id', p_asset_id, 'entries_removed', removed, 'undo_kind', 'fixed_asset_delete'));
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      response := private.mcp_refused(sqlerrm);
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

create function public.mcp_list_fixed_assets(p_status text default null, p_project_id uuid default null)
returns jsonb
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
  return jsonb_build_object('assets', coalesce((
    select jsonb_agg(j order by j ->> 'placed_in_service', j ->> 'name')
    from (
      select private.fa_json(cid, x.id, false) as j
      from public.fixed_assets x
      where x.company_id = cid and (p_project_id is null or x.project_id = p_project_id)
    ) q
    where p_status is null or q.j ->> 'status' = p_status
  ), '[]'::jsonb));
end;
$$;

create function public.mcp_get_fixed_asset(p_asset_id uuid)
returns jsonb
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
  if not exists (select 1 from public.fixed_assets x where x.company_id = cid and x.id = p_asset_id) then
    return null;
  end if;
  return private.fa_json(cid, p_asset_id, true) || jsonb_build_object('disposal', private.fa_disposal(cid, p_asset_id));
end;
$$;

do $grants$
declare
  fn text;
begin
  foreach fn in array array[
    'public.mcp_create_fixed_asset(text,text,text,date,bigint,uuid,bigint,bigint,numeric,uuid,bigint,date,text,text)',
    'public.mcp_update_fixed_asset(text,uuid,jsonb)',
    'public.mcp_dispose_fixed_asset(text,uuid,date,text,bigint)',
    'public.mcp_delete_fixed_asset(text,uuid)',
    'public.mcp_list_fixed_assets(text,uuid)',
    'public.mcp_get_fixed_asset(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end
$grants$;

-- ---------------------------------------------------------------------------
-- 6. The write kinds: the check constraints, mcp_refused, mcp_undo.
-- ---------------------------------------------------------------------------
do $kinds$
declare
  def text;
  kinds constant text := $k$'fixed_asset_create'::text, 'fixed_asset_update'::text, 'fixed_asset_dispose'::text, 'fixed_asset_delete'::text$k$;
begin
  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_kind_check');
  if pg_temp.anchor_count(def, ']))') <> 1 then
    raise exception 'mcp_writes_kind_check is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_kind_check';
  execute 'alter table private.mcp_writes add constraint mcp_writes_kind_check '
    || replace(def, ']))', ', ' || kinds || ']))');

  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_target');
  if right(def, 1) <> ')' then
    raise exception 'mcp_writes_target is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_target';
  execute 'alter table private.mcp_writes add constraint mcp_writes_target '
    || left(def, length(def) - 1)
    || ' OR ((kind = ANY (ARRAY[' || kinds || '])) AND (prior ? ''asset_id''::text) AND (prior ? ''before''::text) AND (prior ? ''after''::text)))';
end
$kinds$;

do $refused$
declare
  def text;
  anchor constant text := $a$      when p_message = 'loan_closed' then 'loan closed'$a$;
begin
  def := pg_get_functiondef('private.mcp_refused(text)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'mcp_refused is not the expected definition';
  end if;
  def := replace(def, anchor, $n$      -- FLOW-1385: fixed assets.
      when p_message in (
        'asset not found',
        'the asset is disposed',
        'depreciation is already posted',
        'placed_in_service is after today',
        'land and salvage must be below the cost basis',
        'salvage is only for straight_line',
        'prior_through is before placed_in_service',
        'prior_through is after disposed_on',
        'prior_through is before the first month of depreciation',
        'prior_through is after today',
        'depreciation is already posted through prior_through',
        'depreciation already posted is above the new basis',
        'every month is posted: add the change as its own asset',
        'prior depreciation is above the depreciable basis',
        'disposed_on must be between placed_in_service and today',
        'post the due depreciation first',
        'the entry belongs to a depreciation schedule'
      ) then p_message
$n$ || anchor);
  execute def;
end
$refused$;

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
  def := replace(def, a_kinds,
    $n$p_kind not in ('fixed_asset_create', 'fixed_asset_update', 'fixed_asset_dispose', 'fixed_asset_delete', $n$);
  def := replace(def, a_lookup, a_lookup || $n$
        or (p_kind in ('fixed_asset_create', 'fixed_asset_update', 'fixed_asset_dispose', 'fixed_asset_delete')
          and w.kind = p_kind and w.prior->>'asset_id' = p_id::text)$n$);
  def := replace(def, a_branch, $n$    elsif p_kind in ('fixed_asset_create', 'fixed_asset_update', 'fixed_asset_dispose', 'fixed_asset_delete') then
      -- FLOW-1385: the asset goes back while it reads as the write left it.
      response := private.undo_fixed_asset_write(cid, rec);
$n$ || a_branch);
  execute def;
end
$undo$;

-- ---------------------------------------------------------------------------
-- 7. The daily job.
-- ---------------------------------------------------------------------------
do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'flow-depreciation-post skipped: pg_cron is missing';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'flow-depreciation-post') then
    perform cron.unschedule('flow-depreciation-post');
  end if;
  perform cron.schedule('flow-depreciation-post', '47 0 * * *', $job$ select private.depreciation_post_due(); $job$);
end
$cron$;

drop function pg_temp.anchor_count(text, text);

commit;
