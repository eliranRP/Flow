-- FLOW-871: get_breakdown_lines' no-key read with no limit (FLOW-1211) has a hard cap of 5000 rows. Past it the read
-- says has_more, and the paged read (200 a page) still reaches every line. Invented data; amounts are cents.

begin;

select plan(5);

do $users$
begin
  perform tests.create_supabase_user('b871_owner', 'b871-owner@example.com');
end
$users$;

select tests.authenticate_as('b871_owner');
select public.create_company('Example Capped Lines LLC', true);

reset role;

create temp table b871 as select id as co from public.companies where name = 'Example Capped Lines LLC';

-- 5001 expense lines in one month, no category.
insert into public.transactions (
  company_id, direction, doc_kind, pnl_role, line_status, currency, amount_gross, amount_net, amount_original,
  vat_amount, vat_status, doc_date, cash_date, source, idempotency_key, description, user_assigned
)
select (select co from b871), 'expense', 'expense', 'project', 'posted', 'USD', -1000, -1000, 1000, 0, 'source',
  '2026-06-01'::date + (i % 28), '2026-06-01'::date + (i % 28), 'manual', 'b871:' || i, 'bulk' || i, true
from generate_series(1, 5001) i;

select tests.authenticate_as('b871_owner');

create temp table b871_all as
select public.get_breakdown_lines('expense', 'category', null, 'USD', '2026-06-01', '2026-06-30', 'cash', false, null, 0) as body;

select is(jsonb_array_length((select body -> 'rows' from b871_all)), 5000,
  'the no-limit read returns at most 5000 rows');
select is((select body ->> 'has_more' from b871_all), 'true',
  'and says more lines follow');
select is((select body ->> 'count' from b871_all)::integer, 5001,
  'its count is every line');

-- The app's fallback: pages of 200 reach every line.
select is((
  select sum(jsonb_array_length(public.get_breakdown_lines('expense', 'category', null, 'USD', '2026-06-01', '2026-06-30',
    'cash', false, 200, o) -> 'rows'))::integer
  from generate_series(0, 5000, 200) o), 5001, 'the paged read still reaches all 5001 lines');

select is(jsonb_array_length(public.get_breakdown_lines('expense', 'category', null, 'USD', '2026-06-01', '2026-06-30',
  'cash', false, 100000, 0) -> 'rows'), 200, 'a limit is still capped at 200');

select * from finish();

rollback;
