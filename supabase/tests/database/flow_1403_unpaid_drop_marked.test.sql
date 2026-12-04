-- FLOW-1403. An invoice the owner marked paid by hand leaves list_unpaid, and get_dashboard's has_open_imported_invoices
-- (FLOW-1392) does not count it: a company whose only open rows are marked gets an empty list and no key, as the
-- Unpaid screen's "הכל שולם" needs. Clearing the mark (the toast's ביטול) lists the invoice again. Invented data only;
-- amounts are agorot.

begin;

select plan(11);

do $users$
begin
  perform tests.create_supabase_user('f1403_owner', 'f1403-owner@example.com');
end
$users$;

create temp table f1403 (label text primary key, id uuid);
grant all on f1403 to authenticated, service_role;
insert into f1403 (label, id) values ('co', tests.fixture_company('f1403_owner', 'Example Marked LLC'));

-- Two open imported invoices.
insert into f1403 (label, id) select 'x', tests.fixture_line(id, 'f1403:x', 500000, 'income', null, null, '2026-10-01', p_doc_kind => 'invoice') from f1403 where label = 'co';
insert into f1403 (label, id) select 'y', tests.fixture_line(id, 'f1403:y', 300000, 'income', null, null, '2026-10-02', p_doc_kind => 'invoice') from f1403 where label = 'co';
update public.transactions set external_id = idempotency_key
where company_id = (select id from f1403 where label = 'co') and idempotency_key in ('f1403:x', 'f1403:y');

-- The labels of the rows list_unpaid answers, sorted.
create function pg_temp.listed()
returns text[]
language sql
as $$
  select coalesce(array_agg(l.label order by l.label), '{}')
  from jsonb_array_elements(public.list_unpaid()) u
  join pg_temp.f1403 l on l.id = (u->>'id')::uuid;
$$;
grant execute on function pg_temp.listed() to authenticated, service_role;

select tests.authenticate_as('f1403_owner');
select is(pg_temp.listed(), array['x', 'y'], 'both open invoices are listed');

-- Marking one takes it off the list; the other keeps the key.
select is((public.set_invoice_paid((select id from f1403 where label = 'x'), true)->>'marked_paid')::boolean, true, 'the owner marks x paid');
select is(pg_temp.listed(), array['y'], 'a marked invoice is not listed');
select is(public.get_dashboard() -> 'has_open_imported_invoices', 'true'::jsonb, 'the open one keeps the key');
select ok(
  not exists (select 1 from jsonb_array_elements(public.list_unpaid()) u where u->'marked_paid_at' <> 'null'::jsonb),
  'every listed row has marked_paid_at null'
);

-- Every row marked: an empty list and no key at all.
select is((public.set_invoice_paid((select id from f1403 where label = 'y'), true)->>'marked_paid')::boolean, true, 'the owner marks y paid');
select is(jsonb_array_length(public.list_unpaid()), 0, 'every invoice marked: list_unpaid is empty');
select ok(not (public.get_dashboard() ? 'has_open_imported_invoices'), 'every invoice marked: no key, not even false');
select is((select count(*)::int from public.invoice_paid_marks), 2, 'the marks are kept');

-- Clearing a mark (the toast's ביטול) lists the invoice again, and the key comes back.
select is((public.set_invoice_paid((select id from f1403 where label = 'x'), false)->>'marked_paid')::boolean, false, 'the owner clears the mark on x');
select ok(pg_temp.listed() = array['x'] and public.get_dashboard() -> 'has_open_imported_invoices' = 'true'::jsonb, 'x is listed again, and the key is back');

select * from finish();
rollback;
