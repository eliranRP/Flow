-- FLOW-1368. The split answers name only the keys a part has.
-- The preview answer of save_line_split names each part's category and amount, and rest on the rest
-- part only. get_line_split names a part's percent, project, project name, rest and gross_up only when
-- set (rest and gross_up as true), and keeps transaction_id for the app build live during a deploy.
-- A save stores the same parts as before.
-- Invented data only; amounts are cents.

begin;

select plan(14);

do $users$
begin
  perform tests.create_supabase_user('f68_owner', 'f68-owner@example.com');
end
$users$;

insert into public.companies (owner_id, name, is_demo)
values (tests.get_supabase_uid('f68_owner'), 'Example Trims LLC', false);

create temp table f68 (label text primary key, id uuid);
grant all on f68 to authenticated;
insert into f68 (label, id) select 'co', id from public.companies where name = 'Example Trims LLC';

insert into public.projects (company_id, name, status)
values ((select id from f68 where label = 'co'), 'Oak', 'active');
insert into f68 (label, id) select 'oak', id from public.projects where name = 'Oak';

insert into public.categories (company_id, name, kind, sort_order, is_default)
values ((select id from f68 where label = 'co'), 'Rent', 'income', 90, false);
insert into f68 (label, id) select 'rent', id from public.categories
where name = 'Rent' and company_id = (select id from f68 where label = 'co');

insert into public.transactions (
  company_id, direction, doc_kind, line_status, currency,
  amount_gross, amount_net, amount_original, vat_amount, vat_status,
  doc_date, cash_date, source, idempotency_key, project_id, category_id, description, user_assigned
)
values ((select id from f68 where label = 'co'), 'income', 'receipt', 'posted', 'USD',
  50000, 50000, 50000, 0, 'source', '2026-06-27', '2026-06-27', 'manual', 'f68:deposit',
  (select id from f68 where label = 'oak'), (select id from f68 where label = 'rent'), 'Rent deposit', true);
insert into f68 (label, id) select 'txn', id from public.transactions where idempotency_key = 'f68:deposit';

select tests.authenticate_as('f68_owner');

-- A preview names each part's category and amount, and rest on the rest part only (FLOW-1368).
select is(
  (select jsonb_agg(keys order by ord) from (
    select p.ord, (select jsonb_agg(k order by k) from jsonb_object_keys(p.x) k) as keys
    from jsonb_array_elements(public.save_line_split((select id from f68 where label = 'txn'), jsonb_build_array(
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'percent', 40),
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'amount_minor', 10000),
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'rest', true)), true)) with ordinality as p(x, ord)
  ) s),
  '[["amount_minor","category_id"],
    ["amount_minor","category_id"],
    ["amount_minor","category_id","rest"]]'::jsonb,
  'a preview part names its category and amount, and rest only on the rest part');
select is(
  (select jsonb_agg(x -> 'amount_minor') from jsonb_array_elements(public.save_line_split((select id from f68 where label = 'txn'), jsonb_build_array(
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'percent', 40),
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'amount_minor', 10000),
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'rest', true)), true)) x),
  '[20000, 10000, 20000]'::jsonb, 'the preview amounts are the cents a save would store');
select is((select count(*)::integer from private.split_parts), 0, 'a preview stores nothing');

-- A save of the same parts: get_line_split names only the keys each part has.
select lives_ok(
  $$select public.save_line_split((select id from f68 where label = 'txn'), jsonb_build_array(
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'percent', 40),
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'amount_minor', 10000),
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'rest', true)), false)$$,
  'the split saves');
select is(
  (select jsonb_agg(keys order by ord) from (
    select p.ord, (select jsonb_agg(k order by k) from jsonb_object_keys(p.x) k) as keys
    from jsonb_array_elements(public.get_line_split((select id from f68 where label = 'txn')) -> 'parts')
      with ordinality as p(x, ord)
  ) s),
  '[["amount_minor","category_id","category_name","percent","project_id","project_name"],
    ["amount_minor","category_id","category_name","project_id","project_name"],
    ["amount_minor","category_id","category_name","project_id","project_name","rest"]]'::jsonb,
  'get_line_split names a part''s percent and rest only when set');
select is((public.get_line_split((select id from f68 where label = 'txn')) -> 'parts' -> 2 -> 'rest'), 'true'::jsonb,
  'the rest part is marked true');
select is((public.get_line_split((select id from f68 where label = 'txn')) -> 'parts' -> 0 -> 'percent'), '40'::jsonb,
  'the percent part keeps its percent');
select is((public.get_line_split((select id from f68 where label = 'txn')) ->> 'transaction_id'),
  (select id::text from f68 where label = 'txn'), 'get_line_split keeps transaction_id for the live app build');
select is((public.get_line_split((select id from f68 where label = 'txn')) ->> 'parts_match')::boolean, true,
  'the saved parts still match the line');

-- A gross-up part (same kind as the line: contra) and a memo: each keeps its keys, and only the set ones.
select lives_ok(
  $$select public.save_line_split((select id from f68 where label = 'txn'), jsonb_build_array(
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'amount_minor', 60000, 'memo', 'Rent, month 6'),
      jsonb_build_object('category_id', (select id from f68 where label = 'rent'),
        'project_id', (select id from f68 where label = 'oak'), 'amount_minor', 10000, 'gross_up', true)), false)$$,
  'the split with a gross-up part saves');
select is(
  (select jsonb_agg(keys order by ord) from (
    select p.ord, (select jsonb_agg(k order by k) from jsonb_object_keys(p.x) k) as keys
    from jsonb_array_elements(public.get_line_split((select id from f68 where label = 'txn')) -> 'parts')
      with ordinality as p(x, ord)
  ) s),
  '[["amount_minor","category_id","category_name","memo","project_id","project_name"],
    ["amount_minor","category_id","category_name","effect","gross_up","project_id","project_name"]]'::jsonb,
  'a gross-up part names gross_up and effect, and a memo only when set');
select is((public.get_line_split((select id from f68 where label = 'txn')) -> 'parts' -> 1 ->> 'effect'), 'contra',
  'a gross-up part of the line''s own kind is contra');
select is((public.get_line_split((select id from f68 where label = 'txn')) -> 'parts' -> 0 ->> 'memo'), 'Rent, month 6',
  'the memo is kept on its part');
select is((select count(*)::integer from private.split_parts s where s.transaction_id = (select id from f68 where label = 'txn')), 2,
  'the save leaves two parts');

select * from finish();
rollback;
