-- FLOW-335, FLOW-1384. list_unpaid returns the SUMIT document link stored on an invoice imported before
-- SUMIT was removed (the lines stay as history): the stored link is listed, an invoice with no link lists
-- null, and another company's link is not listed. Invented data only. Amounts are agorot.

begin;

select plan(3);

do $users$
begin
  perform tests.create_supabase_user('udu_owner', 'udu-owner@example.com');
  perform tests.create_supabase_user('udu_other', 'udu-other@example.com');
end
$users$;

insert into public.companies (owner_id, name, is_demo)
values
  (tests.get_supabase_uid('udu_owner'), 'Example Links LLC', false),
  (tests.get_supabase_uid('udu_other'), 'Example Other Links LLC', false);

create temp table udu (label text primary key, id uuid);
grant all on udu to authenticated, service_role;
insert into udu (label, id) select 'co', id from public.companies where name = 'Example Links LLC';
insert into udu (label, id) select 'other_co', id from public.companies where name = 'Example Other Links LLC';

-- Two invoices of co (one with a link, one without) and one of other_co, as the SUMIT sync left them.
create or replace function pg_temp.invoice(p_co text, p_ext text, p_url text)
returns void
language plpgsql
as $$
declare
  line uuid;
begin
  line := tests.fixture_line(
    (select id from pg_temp.udu where label = p_co), 'sumit:' || p_ext, 11800, 'income',
    null, null, '2026-06-01', 'ILS', 'posted', 'sumit', 'project', 'invoice');
  update public.transactions
  set external_id = p_ext,
      provider_meta = case when p_url is null then '{}'::jsonb else jsonb_build_object('document_url', p_url) end
  where id = line;
end;
$$;

select pg_temp.invoice('co', 'udu-1', 'https://pay.sumit.co.il/example/doc-1');
select pg_temp.invoice('co', 'udu-3', null);
select pg_temp.invoice('other_co', 'udu-9', 'https://pay.sumit.co.il/example/doc-9');

-- The document_url list_unpaid returns for one invoice, as the signed-in user.
create or replace function pg_temp.listed_url(p_ext text)
returns jsonb
language sql
as $$
  select u->'document_url'
  from jsonb_array_elements(public.list_unpaid()) u
  where u->>'id' = (select id::text from public.transactions where external_id = p_ext)
$$;
grant execute on function pg_temp.listed_url(text) to authenticated;

select tests.authenticate_as('udu_owner');
select is(pg_temp.listed_url('udu-1'), to_jsonb('https://pay.sumit.co.il/example/doc-1'::text),
  'list_unpaid returns the link');
select is(pg_temp.listed_url('udu-3'), 'null'::jsonb, 'an invoice with no link lists null');
select is(pg_temp.listed_url('udu-9'), null, 'another company''s invoice is not listed');

select * from finish();
rollback;
