-- FLOW-1436 (decision 0282). A line split to a loan counts for its loan's recurring charge (the loan's first
-- paying supplier), whatever payee the bank gave it; recurring_amount_changes lists this month's arrivals off
-- the usual amount by more than 1% or 5 units, with a loan payment's parts. Invented data only. Amounts are
-- agorot. "Today" is 2026-12-09.

begin;

select plan(30);

do $users$
begin
  perform tests.create_supabase_user('li_owner', 'li-owner@example.com');
  perform tests.create_supabase_user('li_editor', 'li-editor@example.com');
  perform tests.create_supabase_user('li_outsider', 'li-outsider@example.com');
  perform tests.create_supabase_user('li_nobody', 'li-nobody@example.com');
end
$users$;

create temp table li (label text primary key, id uuid);
grant all on li to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
as $$ select id from pg_temp.li where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

insert into li (label, id) values
  ('co', tests.fixture_company('li_owner', 'Example Loan Identity LLC')),
  ('other_co', tests.fixture_company('li_outsider', 'Example Outside LLC'));
insert into public.company_members (company_id, user_id, role)
values (pg_temp.id('co'), tests.get_supabase_uid('li_editor'), 'editor');
insert into li (label, id) values
  ('elm', tests.fixture_project(pg_temp.id('co'), 'Elm House')),
  ('birch', tests.fixture_project(pg_temp.id('co'), 'Birch Yard')),
  ('cedar', tests.fixture_project(pg_temp.id('co'), 'Cedar Lot')),
  ('utilities', tests.fixture_category(pg_temp.id('co'), 'Utilities'));

-- northgate: the servicer of Elm's loan since September. ngsvc: the same servicer under the bank's short
-- name, first seen in December. willow: a monthly utility bill. ngsvc also has a line of its own that pays
-- no loan. Birch's loan: pine paid it in August, pinesvc (its short name) since. Cedar's loan: oak paid it
-- in August and September, then it moved to summit, which the owner marked recurring.
insert into public.suppliers (company_id, name)
select pg_temp.id('co'), n
from unnest(array['Northgate Servicing', 'NGSVC Payments', 'Willow Power', 'Pine Lending', 'PINESVC Pay',
  'Oak Servicing', 'Summit Loan Care']) n;
insert into li (label, id)
select lower(split_part(s.name, ' ', 1)), s.id
from public.suppliers s where s.company_id = pg_temp.id('co');

insert into public.loans (company_id, name, principal_minor, annual_rate_ppm, term_months, start_date, payment_minor,
  escrow_minor, currency, project_id)
values
  (pg_temp.id('co'), 'Elm mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('elm')),
  (pg_temp.id('co'), 'Birch mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('birch')),
  (pg_temp.id('co'), 'Cedar mortgage', 10000000, 60000, 360, '2026-08-01', 200000, 60000, 'ILS', pg_temp.id('cedar'));
insert into li select 'loan', id from public.loans where name = 'Elm mortgage';
insert into li select 'birch_loan', id from public.loans where name = 'Birch mortgage';
insert into li select 'cedar_loan', id from public.loans where name = 'Cedar mortgage';

-- label, party, project, loan, date, amount (positive), interest, escrow, principal (null: no loan split)
create temp table li_lines (label text, party text, project text, loan text, doc_date date, amount bigint,
  interest bigint, escrow bigint, principal bigint);
insert into li_lines values
  ('ng_09', 'northgate', 'elm', 'loan', '2026-09-06', 200000, 80000, 60000, 60000),
  ('ng_10', 'northgate', 'elm', 'loan', '2026-10-06', 200000, 80000, 60000, 60000),
  ('ng_11', 'northgate', 'elm', 'loan', '2026-11-06', 200000, 80000, 60000, 60000),
  -- December: the escrow went up 24000 (12% of the payment), under the bank's short name.
  ('ng_12', 'ngsvc', 'elm', 'loan', '2026-12-08', 224000, 80000, 84000, 60000),
  ('ngsvc_fee', 'ngsvc', 'elm', null, '2026-12-02', 3000, null, null, null),
  ('willow_09', 'willow', 'elm', null, '2026-09-03', 10000, null, null, null),
  ('willow_10', 'willow', 'elm', null, '2026-10-03', 10000, null, null, null),
  ('willow_11', 'willow', 'elm', null, '2026-11-03', 10000, null, null, null),
  -- 3% more (300 units: over 1%, under the 5-unit floor): no change.
  ('willow_12', 'willow', 'elm', null, '2026-12-03', 10300, null, null, null),
  ('pine_08', 'pine', 'birch', 'birch_loan', '2026-08-04', 200000, 80000, 60000, 60000),
  ('pinesvc_09', 'pinesvc', 'birch', 'birch_loan', '2026-09-04', 200000, 80000, 60000, 60000),
  ('pinesvc_10', 'pinesvc', 'birch', 'birch_loan', '2026-10-04', 200000, 80000, 60000, 60000),
  ('pinesvc_11', 'pinesvc', 'birch', 'birch_loan', '2026-11-04', 200000, 80000, 60000, 60000),
  ('oak_08', 'oak', 'cedar', 'cedar_loan', '2026-08-05', 200000, 80000, 60000, 60000),
  ('oak_09', 'oak', 'cedar', 'cedar_loan', '2026-09-05', 200000, 80000, 60000, 60000),
  ('summit_10', 'summit', 'cedar', 'cedar_loan', '2026-10-05', 200000, 80000, 60000, 60000),
  ('summit_11', 'summit', 'cedar', 'cedar_loan', '2026-11-05', 200000, 80000, 60000, 60000),
  ('summit_12', 'summit', 'cedar', 'cedar_loan', '2026-12-05', 200000, 80000, 60000, 60000);

insert into li (label, id)
select l.label, tests.fixture_line(pg_temp.id('co'), 'li:' || l.label, l.amount, 'expense', pg_temp.id(l.project),
  pg_temp.id('utilities'), l.doc_date)
from li_lines l;
update public.transactions t
set supplier_id = pg_temp.id(l.party)
from li_lines l
where t.id = pg_temp.id(l.label);

select tests.loan_split(pg_temp.id(l.label), pg_temp.id(l.loan), jsonb_build_array(
  jsonb_build_object('part', 'interest', 'amount_minor', l.interest, 'scheduled_minor', 80000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'ריבית משכנתא')),
  jsonb_build_object('part', 'escrow', 'amount_minor', l.escrow, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'מסים וביטוח')),
  jsonb_build_object('part', 'principal', 'amount_minor', l.principal, 'scheduled_minor', 60000,
    'category_id', (select c.id from public.categories c where c.company_id = pg_temp.id('co') and c.kind = 'expense'
      and c.name = 'תשלומי הלוואה'))))
from li_lines l
where l.interest is not null;

-- The owner marked summit recurring when Cedar's loan moved to it.
select private.write_recurring_override(pg_temp.id('co'), 'expense', pg_temp.id('summit'), 'ILS',
  pg_temp.id('cedar'), 'recurring', to_jsonb(true));

-- 1. The loan's home party.
select is(
  (select party_id from private.loan_line_parties(pg_temp.id('co')) where transaction_id = pg_temp.id('ng_12')),
  pg_temp.id('northgate'),
  'a loan payment under a new payee counts for the loan''s payee'
);
select set_eq(
  $$select transaction_id from private.loan_line_parties(pg_temp.id('co'))$$,
  $$select pg_temp.id(l) from unnest(array['ng_12', 'pinesvc_09', 'pinesvc_10', 'pinesvc_11']) l$$,
  'mapped: the new name''s payments, every month it keeps paying; not the payee''s own lines, a line that pays no loan, or a servicer the owner marked recurring'
);
select is(
  (select party_id from private.loan_line_parties(pg_temp.id('co')) where transaction_id = pg_temp.id('pinesvc_11')),
  pg_temp.id('pine'),
  'a later payment under the new name still counts for the loan''s payee'
);
select is(
  (select party_id from private.recurring_line_parts(pg_temp.id('co'), '2026-12-01', '2026-12-31')
   where id = pg_temp.id('ng_12')),
  pg_temp.id('northgate'),
  'recurring_line_parts reads the line as the home party''s'
);
select is(
  (select line_party_id from private.recurring_line_parts(pg_temp.id('co'), '2026-12-01', '2026-12-31')
   where id = pg_temp.id('ng_12')),
  pg_temp.id('ngsvc'),
  'and keeps the line''s own supplier as line_party_id'
);
select is(
  (select party_id from private.recurring_line_parts(pg_temp.id('co'), '2026-12-01', '2026-12-31')
   where id = pg_temp.id('ngsvc_fee')),
  pg_temp.id('ngsvc'),
  'the new payee''s line that pays no loan stays its own'
);
select is(
  (select supplier_id from public.transactions where id = pg_temp.id('ng_12')),
  pg_temp.id('ngsvc'),
  'nothing is merged: the line''s supplier is unchanged'
);

-- 2. The recurring readers follow.
select is(
  (select e->>'state' from jsonb_array_elements(private.recurring_schedule_json(pg_temp.id('co'), '2026-12-09')) e
   where e->>'party_id' = pg_temp.id('northgate')::text),
  'arrived',
  'the loan''s charge has arrived this month'
);
select is(
  (select (e->>'amount_minor')::bigint from jsonb_array_elements(private.recurring_schedule_json(pg_temp.id('co'), '2026-12-09')) e
   where e->>'party_id' = pg_temp.id('northgate')::text),
  -224000::bigint,
  'with this month''s payment as its amount'
);
select ok(
  exists (select 1 from private.recurring_month_lines(pg_temp.id('co'), '2026-12-31') rl where rl.id = pg_temp.id('ng_12')),
  'the month''s lines read the payment as recurring (Home''s קבועים ששולמו)'
);
select is(
  (select party_id from private.payment_party(pg_temp.id('co'), pg_temp.id('ng_12'))),
  pg_temp.id('northgate'),
  'the line page acts on the loan''s charge'
);
select ok(
  exists (select 1 from private.recurring_party_lines(pg_temp.id('co'), 'expense', pg_temp.id('northgate'), 'ILS') l
          where l.id = pg_temp.id('ng_12')),
  'the charge''s lines include the payment'
);

-- 3. The amount change.
create temp table li_changes (j jsonb);
grant all on li_changes to authenticated, anon;
select tests.authenticate_as('li_owner');
insert into li_changes select public.recurring_amount_changes('2026-12-09');
select tests.clear_authentication();
reset role;

select is(
  (select jsonb_array_length(j) from li_changes),
  1,
  'one change: the loan payment; the utility''s 3% is under the floor'
);
select is(
  (select (j->0->>'difference_minor')::bigint from li_changes),
  24000::bigint,
  'the difference is +24000'
);
select is(
  (select (j->0->>'typical_amount_minor')::bigint from li_changes),
  -200000::bigint,
  'against the usual 200000'
);
select is(
  (select (j->0->>'suggested_usual_minor')::bigint from li_changes),
  224000::bigint,
  'the suggested usual amount is the payment'
);
select is(
  (select j->0->>'changed_part' from li_changes),
  'escrow',
  'escrow explains the difference'
);
select is(
  (select (c->>'previous_minor')::bigint from li_changes, jsonb_array_elements(j->0->'components') c
   where c->>'part' = 'escrow'),
  60000::bigint,
  'the escrow part names the previous payment''s escrow'
);
select is(
  (select j->0->>'loan_id' from li_changes),
  pg_temp.id('loan')::text,
  'and the loan'
);

-- Dismissals are per user: hiding a change for the owner leaves it on the editor's list.
select tests.authenticate_as('li_owner');
select is(
  public.dismiss_recurring_alert('change', pg_temp.id('ng_12')::text) ->> 'dismissed',
  'true',
  'the owner sets the amount change aside'
);
select is(
  (select jsonb_array_length(public.recurring_amount_changes('2026-12-09'))),
  0,
  'a dismissed amount change leaves the owner''s list'
);
select tests.authenticate_as('li_editor');
select is(
  (select jsonb_array_length(public.recurring_amount_changes('2026-12-09'))),
  1,
  'the editor still sees the same amount change'
);
select is(
  (select public.recurring_amount_changes('2026-12-09') -> 0 ->> 'transaction_id'),
  pg_temp.id('ng_12')::text,
  'and it is the December loan payment'
);
select tests.authenticate_as('li_owner');
select is(
  public.undismiss_recurring_alert('change', pg_temp.id('ng_12')::text) ->> 'dismissed',
  'false',
  'the owner restores the amount change'
);
select is(
  (select jsonb_array_length(public.recurring_amount_changes('2026-12-09'))),
  1,
  'undismiss brings the amount change back for the owner'
);
select tests.clear_authentication();
reset role;

-- 4. The owner's usual amount at the new payment: no change is left.
select private.write_recurring_override(pg_temp.id('co'), 'expense', pg_temp.id('northgate'), 'ILS',
  pg_temp.id('elm'), 'amount', to_jsonb(224000));
select tests.authenticate_as('li_owner');
select is(
  (select jsonb_array_length(public.recurring_amount_changes('2026-12-09'))),
  0,
  'once the usual amount is the new payment, nothing is listed'
);
select tests.clear_authentication();
reset role;

-- 5. "Not the same" keeps the line its own.
insert into public.recurring_matches (company_id, direction, party_id, match_party_id, same, set_by, set_at)
values (pg_temp.id('co'), 'expense', pg_temp.id('northgate'), pg_temp.id('ngsvc'), false,
  tests.get_supabase_uid('li_owner'), now());
select ok(
  not exists (select 1 from private.loan_line_parties(pg_temp.id('co')) where transaction_id = pg_temp.id('ng_12')),
  'an answer "not the same" for the pair keeps the payment its own payee''s'
);

-- 6. Access.
select tests.authenticate_as('li_outsider');
select is(
  (select jsonb_array_length(public.recurring_amount_changes('2026-12-09'))),
  0,
  'another company''s member reads only their own company'
);
select tests.clear_authentication();
reset role;

-- A signed-in member of no company is refused, not given an empty list (the company guard).
select tests.authenticate_as('li_nobody');
select throws_ok(
  $$select public.recurring_amount_changes('2026-12-09')$$,
  '42501',
  null,
  'a member of no company is refused'
);
select tests.clear_authentication();
reset role;
set local role anon;
select throws_ok(
  $$select public.recurring_amount_changes('2026-12-09')$$,
  '42501',
  null,
  'anon cannot read it'
);
reset role;

select * from finish();
rollback;
