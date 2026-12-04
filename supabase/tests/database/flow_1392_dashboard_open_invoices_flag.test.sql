-- FLOW-1392. get_dashboard answers "has_open_imported_invoices": true when list_unpaid would answer a row, and has no
-- such key at all (not even false) otherwise: a company with no imported invoice, one whose invoices are removed or
-- paid in full, a signed-in user with no company. The key and list_unpaid agree for every company here. The rest of
-- the answer is as before. Invented data only; amounts are agorot.

begin;

select plan(14);

do $users$
begin
  perform tests.create_supabase_user('f92_owner', 'f92-owner@example.com');
  perform tests.create_supabase_user('f92_manual', 'f92-manual@example.com');
  perform tests.create_supabase_user('f92_none', 'f92-none@example.com');
end
$users$;

create temp table f92 (label text primary key, id uuid);
grant all on f92 to authenticated, service_role;
insert into f92 (label, id) values ('imp', tests.fixture_company('f92_owner', 'Example Imported LLC'));
insert into f92 (label, id) values ('man', tests.fixture_company('f92_manual', 'Example Manual LLC'));

-- Company "imp": an open imported invoice, one removed, one paid in full by a receipt, one half paid.
insert into f92 (label, id) select 'open', tests.fixture_line(id, 'f92:open', 500000, 'income', null, null, '2026-10-01', p_doc_kind => 'invoice') from f92 where label = 'imp';
insert into f92 (label, id) select 'gone', tests.fixture_line(id, 'f92:gone', 300000, 'income', null, null, '2026-10-02', p_doc_kind => 'invoice') from f92 where label = 'imp';
insert into f92 (label, id) select 'paid', tests.fixture_line(id, 'f92:paid', 200000, 'income', null, null, '2026-10-03', p_doc_kind => 'invoice') from f92 where label = 'imp';
insert into f92 (label, id) select 'rcpt', tests.fixture_line(id, 'f92:rcpt', 200000, 'income', null, null, '2026-10-04', p_doc_kind => 'receipt') from f92 where label = 'imp';
-- Company "man": a manual invoice (no external_id), as every manual invoice is.
insert into f92 (label, id) select 'manual', tests.fixture_line(id, 'f92:manual', 400000, 'income', null, null, '2026-10-05', p_doc_kind => 'invoice') from f92 where label = 'man';

update public.transactions set external_id = idempotency_key
where company_id = (select id from f92 where label = 'imp') and idempotency_key in ('f92:open', 'f92:gone', 'f92:paid');
update public.transactions set linked_external_id = 'f92:paid' where id = (select id from f92 where label = 'rcpt');
update public.transactions set removed_at = now() where id = (select id from f92 where label = 'gone');

select tests.authenticate_as('f92_owner');
select is(public.get_dashboard() -> 'has_open_imported_invoices', 'true'::jsonb, 'an open imported invoice sets the key');
select is(jsonb_array_length(public.list_unpaid()), 1, 'and list_unpaid answers that one row (the removed and the paid-in-full invoices are not in it)');
select ok(public.get_dashboard() ? 'after_overhead' and public.get_dashboard() ? 'review_count', 'the rest of the answer is there');

-- A receipt for part of the invoice leaves it open; paying it in full takes the key away.
reset role;
update public.transactions set amount_gross = 100000, amount_net = 100000 where id = (select id from f92 where label = 'rcpt');
update public.transactions set linked_external_id = 'f92:open' where id = (select id from f92 where label = 'rcpt');
select tests.authenticate_as('f92_owner');
select is(public.get_dashboard() -> 'has_open_imported_invoices', 'true'::jsonb, 'a part-paid invoice keeps the key');

reset role;
update public.transactions set removed_at = now() where id = (select id from f92 where label = 'open');
update public.transactions set removed_at = null, amount_gross = 400000, amount_net = 400000 where id = (select id from f92 where label = 'rcpt');
update public.transactions set linked_external_id = 'f92:paid' where id = (select id from f92 where label = 'rcpt');
update public.transactions set amount_gross = 400000, amount_net = 400000 where id = (select id from f92 where label = 'paid');
select tests.authenticate_as('f92_owner');
select ok(not (public.get_dashboard() ? 'has_open_imported_invoices'), 'only removed or paid-in-full invoices: no key at all, not even false');
select is(jsonb_array_length(public.list_unpaid()), 0, 'and list_unpaid is empty');

-- FLOW-1403: a row the owner marked paid is not a list_unpaid row any more, so the key goes with it.
reset role;
update public.transactions set removed_at = null where id = (select id from f92 where label = 'open');
insert into public.invoice_paid_marks (transaction_id, company_id) select id, (select id from f92 where label = 'imp') from f92 where label = 'open';
select tests.authenticate_as('f92_owner');
select ok(not (public.get_dashboard() ? 'has_open_imported_invoices'), 'a marked-paid open invoice leaves the key out (FLOW-1403)');
select is(jsonb_array_length(public.list_unpaid()), 0, 'and list_unpaid leaves it out too');

-- An invoice linked to its bank deposit is settled: it is not in list_unpaid, so the key goes.
reset role;
insert into f92 (label, id) select 'bank', tests.fixture_line(id, 'f92:bank', 500000, 'income', null, null, '2026-10-06', p_doc_kind => 'receipt') from f92 where label = 'imp';
insert into public.invoice_payment_links (transaction_id, company_id, bank_transaction_id)
select (select id from f92 where label = 'open'), (select id from f92 where label = 'imp'), (select id from f92 where label = 'bank');
select tests.authenticate_as('f92_owner');
select ok(not (public.get_dashboard() ? 'has_open_imported_invoices'), 'an invoice linked to its bank deposit leaves the key out');
select is(jsonb_array_length(public.list_unpaid()), 0, 'and list_unpaid is empty');

select tests.authenticate_as('f92_manual');
select ok(not (public.get_dashboard() ? 'has_open_imported_invoices'), 'a manual invoice (no external_id) leaves the key out');
select is(jsonb_array_length(public.list_unpaid()), 0, 'and list_unpaid is empty for it');

-- A user with no company: the empty answer, no key.
select tests.authenticate_as('f92_none');
select ok(not (public.get_dashboard() ? 'has_open_imported_invoices') and public.get_dashboard() -> 'company_id' = 'null'::jsonb, 'no company: the empty answer without the key');

-- Another company never sees this one's key.
select tests.authenticate_as('f92_manual');
select ok(public.get_dashboard() ->> 'company_id' = (select id::text from f92 where label = 'man') and not (public.get_dashboard() ? 'has_open_imported_invoices'), 'a company reads its own answer only');

select * from finish();
rollback;
