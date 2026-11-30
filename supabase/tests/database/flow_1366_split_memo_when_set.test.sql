-- FLOW-1366. A split part carries its memo only when it has one: the preview answer of
-- save_line_split names no memo, and get_line_split names a part's memo only when it is set.
-- Invented data only; amounts are cents.

begin;

select plan(7);

do $users$
begin
  perform tests.create_supabase_user('f66_owner', 'f66-owner@example.com');
end
$users$;

insert into public.companies (owner_id, name, is_demo)
values (tests.get_supabase_uid('f66_owner'), 'Example Memo Set LLC', false);

create temp table f66 (label text primary key, id uuid);
grant all on f66 to authenticated;
insert into f66 (label, id) select 'co', id from public.companies where name = 'Example Memo Set LLC';

insert into public.projects (company_id, name, status)
values ((select id from f66 where label = 'co'), 'Oak', 'active');
insert into f66 (label, id) select 'oak', id from public.projects where name = 'Oak';

insert into public.categories (company_id, name, kind, sort_order, is_default)
values ((select id from f66 where label = 'co'), 'Rent', 'income', 90, false);
insert into f66 (label, id) select 'rent', id from public.categories
where name = 'Rent' and company_id = (select id from f66 where label = 'co');

insert into public.transactions (
  company_id, direction, doc_kind, line_status, currency,
  amount_gross, amount_net, amount_original, vat_amount, vat_status,
  doc_date, cash_date, source, idempotency_key, project_id, category_id, description, user_assigned
)
values ((select id from f66 where label = 'co'), 'income', 'receipt', 'posted', 'USD',
  50000, 50000, 50000, 0, 'source', '2026-06-27', '2026-06-27', 'manual', 'f66:deposit',
  (select id from f66 where label = 'oak'), (select id from f66 where label = 'rent'), 'Rent deposit', true);
insert into f66 (label, id) select 'txn', id from public.transactions where idempotency_key = 'f66:deposit';

-- One part with a memo (given with spaces) and one with no memo key at all.
create function pg_temp.parts() returns jsonb
language sql
as $$
  select jsonb_build_array(
    jsonb_build_object('category_id', (select id from f66 where label = 'rent'),
      'project_id', (select id from f66 where label = 'oak'), 'amount_minor', 30000, 'memo', '  Rent, month 6  '),
    jsonb_build_object('category_id', (select id from f66 where label = 'rent'),
      'project_id', (select id from f66 where label = 'oak'), 'amount_minor', 20000))
$$;
grant execute on function pg_temp.parts() to authenticated;

select tests.authenticate_as('f66_owner');

-- A preview names no memo, even for the part that has one.
select is(
  (select jsonb_agg(x ? 'memo') from jsonb_array_elements(public.save_line_split(
    (select id from f66 where label = 'txn'), pg_temp.parts(), true)) x),
  '[false, false]'::jsonb, 'the preview names no memo');
select is((select count(*)::integer from private.split_parts), 0, 'a preview stores nothing');

-- A save stores the memo of the part that has one.
select lives_ok(
  $$select public.save_line_split((select id from f66 where label = 'txn'), pg_temp.parts(), false)$$,
  'the split saves with one memo');

-- get_line_split names a part's memo only when it is set.
select is(
  (select jsonb_agg(x ? 'memo') from jsonb_array_elements(public.get_line_split((select id from f66 where label = 'txn')) -> 'parts') x),
  '[true, false]'::jsonb, 'get_line_split names the memo of the part that has one, and no other');
select is(
  (select jsonb_agg(x -> 'memo') from jsonb_array_elements(public.get_line_split((select id from f66 where label = 'txn')) -> 'parts') x),
  '["Rent, month 6", null]'::jsonb, 'the memo is kept, trimmed');

-- A split with no memos names none.
select lives_ok(
  $$select public.save_line_split((select id from f66 where label = 'txn'), jsonb_build_array(
    jsonb_build_object('category_id', (select id from f66 where label = 'rent'), 'amount_minor', 30000),
    jsonb_build_object('category_id', (select id from f66 where label = 'rent'), 'amount_minor', 20000)), false)$$,
  'a split with no memos saves');
select is(
  (select jsonb_agg(x ? 'memo') from jsonb_array_elements(public.get_line_split((select id from f66 where label = 'txn')) -> 'parts') x),
  '[false, false]'::jsonb, 'get_line_split names no memo when none is set');

select * from finish();
rollback;
