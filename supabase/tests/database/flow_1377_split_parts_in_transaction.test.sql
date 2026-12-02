-- FLOW-1377. get_transaction carries a split line's parts.
-- A line with split parts has "line_split": {parts, parts_match} in the get_transaction answer, with the
-- parts get_line_split reads (same keys, same order), and without its transaction_id, currency and
-- line_minor. A line with no split parts has no "line_split" key at all, not even null. A split taken
-- off (parts removed) takes the key away again. A viewer reads it too.
-- Invented data only; amounts are cents.

begin;

select plan(12);

do $users$
begin
  perform tests.create_supabase_user('f77_owner', 'f77-owner@example.com');
  perform tests.create_supabase_user('f77_other', 'f77-other@example.com');
end
$users$;

insert into public.companies (owner_id, name, is_demo)
values (tests.get_supabase_uid('f77_owner'), 'Example Parts LLC', false),
       (tests.get_supabase_uid('f77_other'), 'Example Other LLC', false);

create temp table f77 (label text primary key, id uuid);
grant all on f77 to authenticated;
insert into f77 (label, id) select 'co', id from public.companies where name = 'Example Parts LLC';
insert into f77 (label, id) select 'co2', id from public.companies where name = 'Example Other LLC';

insert into public.projects (company_id, name, status)
values ((select id from f77 where label = 'co'), 'Oak', 'active');
insert into f77 (label, id) select 'oak', id from public.projects where name = 'Oak';

insert into public.categories (company_id, name, kind, sort_order, is_default)
values ((select id from f77 where label = 'co'), 'Rent', 'income', 90, false);
insert into f77 (label, id) select 'rent', id from public.categories
where name = 'Rent' and company_id = (select id from f77 where label = 'co');

insert into public.transactions (
  company_id, direction, doc_kind, line_status, currency,
  amount_gross, amount_net, amount_original, vat_amount, vat_status,
  doc_date, cash_date, source, idempotency_key, project_id, category_id, description, user_assigned
)
values
  ((select id from f77 where label = 'co'), 'income', 'receipt', 'posted', 'USD',
   50000, 50000, 50000, 0, 'source', '2026-06-27', '2026-06-27', 'manual', 'f77:split',
   (select id from f77 where label = 'oak'), (select id from f77 where label = 'rent'), 'Rent deposit', true),
  ((select id from f77 where label = 'co'), 'income', 'receipt', 'posted', 'USD',
   30000, 30000, 30000, 0, 'source', '2026-06-28', '2026-06-28', 'manual', 'f77:plain',
   (select id from f77 where label = 'oak'), (select id from f77 where label = 'rent'), 'Rent plain', true);
insert into f77 (label, id) select 'split', id from public.transactions where idempotency_key = 'f77:split';
insert into f77 (label, id) select 'plain', id from public.transactions where idempotency_key = 'f77:plain';

select tests.authenticate_as('f77_owner');

-- An unsplit line: no line_split key at all.
select ok(
  not (public.get_transaction((select id from f77 where label = 'plain')) ? 'line_split'),
  'an unsplit line has no line_split key');

-- Split the first line: a part of 10000 with a memo, and the rest.
select lives_ok(
  $$select public.save_line_split((select id from f77 where label = 'split'), jsonb_build_array(
      jsonb_build_object('category_id', (select id from f77 where label = 'rent'),
        'project_id', (select id from f77 where label = 'oak'), 'amount_minor', 10000, 'memo', 'First half'),
      jsonb_build_object('rest', true)))$$,
  'the line is split');

select ok(
  public.get_transaction((select id from f77 where label = 'split')) ? 'line_split',
  'a split line has line_split');
select is(
  (select jsonb_agg(k order by k) from jsonb_object_keys(
    public.get_transaction((select id from f77 where label = 'split')) -> 'line_split') k),
  '["parts", "parts_match"]'::jsonb,
  'line_split names only its parts and parts_match');
select is(
  public.get_transaction((select id from f77 where label = 'split')) -> 'line_split' -> 'parts',
  public.get_line_split((select id from f77 where label = 'split')) -> 'parts',
  'the parts are get_line_split''s own, in the same order');
select is(
  jsonb_array_length(public.get_transaction((select id from f77 where label = 'split')) -> 'line_split' -> 'parts'),
  2,
  'both parts come');
select is(
  public.get_transaction((select id from f77 where label = 'split')) -> 'line_split' -> 'parts' -> 0 ->> 'memo',
  'First half',
  'a part''s memo comes with it');
select is(
  public.get_transaction((select id from f77 where label = 'split')) -> 'line_split' -> 'parts_match',
  'true'::jsonb,
  'the parts add up to the line');

-- A bank re-sync that changes the line so the parts no longer add up: parts_match false.
reset role;
update public.transactions set amount_net = 51000, amount_gross = 51000 where id = (select id from f77 where label = 'split');
select tests.authenticate_as('f77_owner');
select is(
  public.get_transaction((select id from f77 where label = 'split')) -> 'line_split' -> 'parts_match',
  'false'::jsonb,
  'a line that changed under its parts says so');
reset role;
update public.transactions set amount_net = 50000, amount_gross = 50000 where id = (select id from f77 where label = 'split');
select tests.authenticate_as('f77_owner');

-- Another company's owner reads nothing of it.
select tests.authenticate_as('f77_other');
select is(
  public.get_transaction((select id from f77 where label = 'split')),
  null::jsonb,
  'another company reads nothing, parts included');

-- A split taken off takes the key away.
select tests.authenticate_as('f77_owner');
select lives_ok(
  $$select public.save_line_split((select id from f77 where label = 'split'), '[]'::jsonb)$$,
  'the split is taken off');
select ok(
  not (public.get_transaction((select id from f77 where label = 'split')) ? 'line_split'),
  'a line with its split taken off has no line_split key');

select * from finish();
rollback;
