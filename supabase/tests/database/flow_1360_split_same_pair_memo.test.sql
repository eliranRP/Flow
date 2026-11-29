-- FLOW-1360. A line splits into parts on the same category and project, each with an optional memo.
-- A deposit of rent, a late fee and a fee refund: two income parts on one category and project and
-- an expense reversal part, each with its own memo. Invented data only; amounts are cents.

begin;

select plan(26);

do $users$
begin
  perform tests.create_supabase_user('spm_owner', 'spm-owner@example.com');
end
$users$;

insert into public.companies (owner_id, name, is_demo)
values (tests.get_supabase_uid('spm_owner'), 'Example Memo LLC', false);

create temp table spm (label text primary key, id uuid);
grant all on spm to authenticated;
insert into spm (label, id) select 'co', id from public.companies where name = 'Example Memo LLC';

insert into public.projects (company_id, name, status)
values ((select id from spm where label = 'co'), 'Maple', 'active');
insert into spm (label, id) select 'maple', id from public.projects where name = 'Maple';

insert into public.categories (company_id, name, kind, sort_order, is_default)
select (select id from spm where label = 'co'), v.name, v.kind::public.category_kind, 90, false
from (values ('Rent', 'income'), ('Bank fees', 'expense')) as v(name, kind);
insert into spm (label, id) select lower(replace(name, ' ', '_')), id from public.categories
where name in ('Rent', 'Bank fees') and company_id = (select id from spm where label = 'co');

insert into public.transactions (
  company_id, direction, doc_kind, line_status, currency,
  amount_gross, amount_net, amount_original, vat_amount, vat_status,
  doc_date, cash_date, source, idempotency_key, project_id, category_id, description, user_assigned
)
values ((select id from spm where label = 'co'), 'income', 'receipt', 'posted', 'USD',
  81650, 81650, 81650, 0, 'source', '2026-06-27', '2026-06-27', 'manual', 'spm:deposit',
  (select id from spm where label = 'maple'), (select id from spm where label = 'rent'), 'Rent deposit', true);
insert into spm (label, id) select 'txn', id from public.transactions where idempotency_key = 'spm:deposit';

insert into private.mcp_credentials (user_id, company_id, token_hash, pepper_kid, scope, expires_at)
values (tests.get_supabase_uid('spm_owner'), (select id from spm where label = 'co'), 'hash-spm-write', 'kid',
  array['write']::text[], '2099-01-01');
insert into spm (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-spm-write';

create function pg_temp.as_mcp() returns void
language plpgsql
as $$
declare
  uid uuid := tests.get_supabase_uid('spm_owner');
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1',
    'mcp_tid', (select id from pg_temp.spm where label = 'write'))::text, true);
end;
$$;
grant execute on function pg_temp.as_mcp() to authenticated, service_role;

create function pg_temp.parts() returns jsonb
language sql
as $$
  select jsonb_build_array(
    jsonb_build_object('category_id', (select id from spm where label = 'rent'),
      'project_id', (select id from spm where label = 'maple'), 'amount_minor', 72900, 'memo', '  Rent, month 6  '),
    jsonb_build_object('category_id', (select id from spm where label = 'rent'),
      'project_id', (select id from spm where label = 'maple'), 'amount_minor', 8500, 'memo', 'Late fee, month 6'),
    jsonb_build_object('category_id', (select id from spm where label = 'bank_fees'),
      'project_id', (select id from spm where label = 'maple'), 'amount_minor', 250, 'memo', 'Fee refund'))
$$;
grant execute on function pg_temp.parts() to authenticated;

-- The P&L of Maple by category, in cents, from the P&L rows (income positive, a cost reversal
-- positive too: it lowers the expense).
create function pg_temp.cat(p_category text) returns bigint
language sql
security definer
as $$
  select sum(l.amount_net)::bigint from private.pnl_lines l
  where l.transaction_id = (select id from pg_temp.spm where label = 'txn')
    and l.project_id = (select id from pg_temp.spm where label = 'maple')
    and l.category_id = (select id from pg_temp.spm where label = p_category)
    and l.in_pnl
$$;
grant execute on function pg_temp.cat(text) to authenticated;

select tests.authenticate_as('spm_owner');

select is(pg_temp.cat('rent'), 81650::bigint, 'before: the whole deposit is rent');

-- A preview of the three parts stores nothing and keeps each memo, trimmed.
select is(
  (select jsonb_agg(x ->> 'memo') from jsonb_array_elements(public.save_line_split(
    (select id from spm where label = 'txn'), pg_temp.parts(), true)) x),
  '["Rent, month 6", "Late fee, month 6", "Fee refund"]'::jsonb, 'the preview returns each memo, trimmed');
select is((select count(*)::integer from private.split_parts), 0, 'a preview stores nothing');

-- The MCP write.
select pg_temp.as_mcp();
select is(public.mcp_split_line('spm-k1', (select id from spm where label = 'txn'), pg_temp.parts()) ->> 'ok', 'true',
  'two parts on one category and project save through MCP');
select tests.authenticate_as('spm_owner');

select is((select count(*)::integer from private.split_parts s where s.transaction_id = (select id from spm where label = 'txn')),
  3, 'three parts, each its own leg');
select is((select sum(s.amount_minor) from private.split_parts s
  where s.transaction_id = (select id from spm where label = 'txn') and s.category_id = (select id from spm where label = 'rent')),
  81400::numeric, 'the two rent parts hold 729.00 and 85.00');
select is(
  (select jsonb_agg(jsonb_build_object('amount_minor', x -> 'amount_minor', 'memo', x -> 'memo') order by o)
   from jsonb_array_elements(public.get_line_split((select id from spm where label = 'txn')) -> 'parts') with ordinality as p(x, o)),
  '[{"amount_minor": 72900, "memo": "Rent, month 6"},
    {"amount_minor": 8500, "memo": "Late fee, month 6"},
    {"amount_minor": 250, "memo": "Fee refund"}]'::jsonb,
  'get_line_split returns each part with its memo, in order');
select is((public.get_line_split((select id from spm where label = 'txn')) ->> 'parts_match')::boolean, true,
  'the parts sum to the line');

-- The P&L per category and project is the sum of the parts.
select is(pg_temp.cat('rent'), 81400::bigint, 'Maple rent is 729.00 + 85.00');
select is(pg_temp.cat('bank_fees'), 250::bigint, 'the fee refund reverses 2.50 of bank fees (a cost is negative, so a reversal is plus)');

-- Memo rules.
select throws_ok(
  $$select public.save_line_split((select id from spm where label = 'txn'), jsonb_build_array(
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 80000, 'memo', '   '),
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 1650)), true)$$,
  'validation', 'a blank memo is refused');
select throws_ok(
  $$select public.save_line_split((select id from spm where label = 'txn'), jsonb_build_array(
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 80000, 'memo', repeat('x', 201)),
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 1650)), true)$$,
  'validation', 'a memo over 200 characters is refused');
select throws_ok(
  $$select public.save_line_split((select id from spm where label = 'txn'), jsonb_build_array(
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 80000, 'memo', 7),
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 1650)), true)$$,
  'validation', 'a memo that is not text is refused');
select lives_ok(
  $$select public.save_line_split((select id from spm where label = 'txn'), jsonb_build_array(
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 80000, 'memo', null),
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 1650)), true)$$,
  'a null memo is no memo');

-- A part with no memo keeps the old shape in line_split_parts, so a write from before still undoes.
select is(
  (select jsonb_agg(x ? 'memo') from jsonb_array_elements(public.save_line_split(
    (select id from spm where label = 'txn'), jsonb_build_array(
      jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 80000),
      jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 1650)), true)) x),
  '[true, true]'::jsonb, 'the preview always names memo');
reset role;
select is(
  (select jsonb_agg(x ? 'memo') from jsonb_array_elements(private.line_split_parts((select id from spm where label = 'txn'))) x),
  '[true, true, true]'::jsonb, 'line_split_parts names a memo that is set');

-- A second write without memos, then undo puts the memos back.
select tests.authenticate_as('spm_owner');
select pg_temp.as_mcp();
select is(public.mcp_split_line('spm-k2', (select id from spm where label = 'txn'), jsonb_build_array(
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 40000),
    jsonb_build_object('category_id', (select id from spm where label = 'rent'), 'amount_minor', 41650))) ->> 'ok', 'true',
  'a split with no memos saves');
reset role;
select is(
  (select jsonb_agg(x ? 'memo') from jsonb_array_elements(private.line_split_parts((select id from spm where label = 'txn'))) x),
  '[false, false]'::jsonb, 'line_split_parts leaves memo out when none is set');
select tests.authenticate_as('spm_owner');
select pg_temp.as_mcp();
select is(public.mcp_undo('spm-u2', 'line_split', (select id from spm where label = 'txn')) ->> 'ok', 'true',
  'undo of the second write succeeds');
select tests.authenticate_as('spm_owner');
select is(
  (select jsonb_agg(x -> 'memo') from jsonb_array_elements(public.get_line_split((select id from spm where label = 'txn')) -> 'parts') x),
  '["Rent, month 6", "Late fee, month 6", "Fee refund"]'::jsonb, 'undo restores the parts with their memos');

-- Undo of the first write puts the line back whole.
select pg_temp.as_mcp();
select is(public.mcp_undo('spm-u1', 'line_split', (select id from spm where label = 'txn')) ->> 'ok', 'true',
  'undo of the first write succeeds');
select tests.authenticate_as('spm_owner');
select is(pg_temp.cat('rent'), 81650::bigint, 'after undo: the whole deposit is rent again');

-- A category move and its undo keep each part's memo.
reset role;
insert into public.categories (company_id, name, kind, sort_order, is_default)
values ((select id from spm where label = 'co'), 'Rent 2', 'income', 91, false);
insert into spm (label, id) select 'rent2', id from public.categories
where name = 'Rent 2' and company_id = (select id from spm where label = 'co');
create temp table spm_move (body jsonb);
grant all on spm_move to authenticated;
select tests.authenticate_as('spm_owner');
select public.save_line_split((select id from spm where label = 'txn'), pg_temp.parts(), false);
select lives_ok(
  $$insert into spm_move select public.move_category_lines((select id from spm where label = 'rent'), (select id from spm where label = 'rent2'))$$,
  'the rent parts move to Rent 2');
select is(
  (select jsonb_agg(x -> 'memo') from jsonb_array_elements(public.get_line_split((select id from spm where label = 'txn')) -> 'parts') x),
  '["Rent, month 6", "Late fee, month 6", "Fee refund"]'::jsonb, 'the move keeps each part''s memo');
select lives_ok(format('select public.undo_category_move(%L)', (select body ->> 'move_id' from spm_move)),
  'the move undoes');
select is(
  (select jsonb_agg(x -> 'memo') from jsonb_array_elements(public.get_line_split((select id from spm where label = 'txn')) -> 'parts') x),
  '["Rent, month 6", "Late fee, month 6", "Fee refund"]'::jsonb, 'and the undo keeps them');

select * from finish();
rollback;
