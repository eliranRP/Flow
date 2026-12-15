-- FLOW-876: recurring_amount_changes returns at most 501 changes, the largest differences first (flow-mcp lists 500
-- and says has_more). 502 invented suppliers each paid 1,000.00 from August to November, and in December 1,011.00
-- plus its number in agorot: differences of 1101 to 1602 agorot, all past the 1% threshold. Today is passed in.
-- @example.com only.

begin;

select plan(3);

select tests.create_supabase_user('f876_cap_owner', 'f876-cap-owner@example.com');

create temp table f876_cap (label text primary key, id uuid);
insert into f876_cap (label, id) values ('co', tests.fixture_company('f876_cap_owner', 'Example Recurring Cap Co'));
insert into f876_cap (label, id)
select 'project', tests.fixture_project((select id from f876_cap where label = 'co'), 'Example House');

insert into public.suppliers (company_id, name)
select (select id from f876_cap where label = 'co'), 'Example Supplier ' || n from generate_series(1, 502) n;

insert into public.transactions (company_id, direction, doc_kind, line_status, currency, amount_gross, amount_net,
  amount_original, vat_amount, vat_status, doc_date, cash_date, source, idempotency_key, project_id, supplier_id,
  description, user_assigned, category_assigned, category_suggested, pnl_role)
select s.company_id, 'expense', 'receipt', 'posted', 'ILS', -v.amount, -v.amount, v.amount, 0, 'source', v.day, v.day,
  'manual', 'f876-cap-' || s.id || '-' || v.day, (select id from f876_cap where label = 'project'), s.id,
  'Example recurring line', true, true, false, 'project'
from (
  select x.id, x.company_id, substring(x.name from '[0-9]+$')::bigint as n
  from public.suppliers x where x.company_id = (select id from f876_cap where label = 'co')
) s
cross join lateral (values
  ('2026-08-05'::date, 100000::bigint),
  ('2026-09-05'::date, 100000::bigint),
  ('2026-10-05'::date, 100000::bigint),
  ('2026-11-05'::date, 100000::bigint),
  ('2026-12-05'::date, 101100 + s.n)
) as v(day, amount);

select tests.authenticate_as('f876_cap_owner');
create temp table f876_cap_out as select public.recurring_amount_changes('2026-12-09') as body;

select is(jsonb_array_length((select body from f876_cap_out)), 501, '502 changes come back as 501');
select is(
  (select min((c->>'difference_minor')::bigint) from jsonb_array_elements((select body from f876_cap_out)) c),
  1102::bigint,
  'the 501 are the largest differences: the smallest left out is 1101'
);
select is(
  (select max((c->>'difference_minor')::bigint) from jsonb_array_elements((select body from f876_cap_out)) c),
  1602::bigint,
  'and the owner gets the largest'
);

reset role;

select * from finish();

rollback;
