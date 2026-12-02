-- L1a review. View masking and defaults, envelope replace, connector role
-- checks, and pending lines out of the category and overhead sums.

begin;

select plan(26);

do $users$
begin
  perform tests.create_supabase_user('rev_a', 'rev-a@test.flow');
  perform tests.create_supabase_user('rev_b', 'rev-b@test.flow');
end
$users$;

create temp table rev (label text primary key, id uuid);
grant all on rev to authenticated;

select tests.authenticate_as('rev_a');
select lives_ok($$select public.create_company('ביקורת', true)$$, 'owner creates a company');
select lives_ok($$select public.upsert_project(null, 'אתר', null, 'active')$$, 'owner opens a project');
insert into rev (label, id) select 'a', id from public.companies;
insert into rev (label, id) select 'project', id from public.projects where name = 'אתר';
insert into rev (label, id)
select 'haul', id from public.categories where company_id = (select id from rev where label = 'a') and name = 'הובלה';

select tests.authenticate_as('rev_b');
select lives_ok($$select public.create_company('אחר', true)$$, 'the other owner creates a company');
insert into rev (label, id) select 'b', id from public.companies where name = 'אחר';

reset role;
select set_config('request.jwt.claim.role', '', true);
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '', true);

-- A SUMIT connection as FLOW-1384 found it (connector_provider keeps 'sumit'; the shared connector
-- functions below still take it), written directly: no SUMIT key can be stored any more.
insert into public.connector_connections (
  company_id, provider, key_ciphertext, key_nonce, dek_ciphertext, dek_nonce, kek_ref, kek_version, envelope_version
)
select id, 'sumit', '\x01'::bytea, '\x0201'::bytea, '\x03'::bytea, '\x0401'::bytea, 'SUMIT_KEK', '1', '3'
from rev where label = 'a';

do $$
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end
$$;

select throws_ok(
  format(
    $$select public.replace_connector_connection(%L::uuid, 'sumit', '\x01', '\x0201', '\x03', '\x0401', '1', '3', true, '{"sumit_company_id": 100}'::jsonb)$$,
    (select id from rev where label = 'a')
  ),
  'P0001',
  'SUMIT is no longer supported',
  'replace_connector_connection refuses a SUMIT key (FLOW-1384)'
);

select throws_ok(
  format(
    $$select public.replace_connector_connection(%L::uuid, 'mercury', '\x01', '\x0201', '\x03', '\x0401', '1', '1', true, '{}'::jsonb)$$,
    (select id from rev where label = 'a')
  ),
  'P0001',
  'envelope format is not accepted',
  'replace_connector_connection rejects format 1'
);

select lives_ok(
  format(
    $$select public.replace_connector_connection(%L::uuid, 'mercury', '\x01', '\x0201', '\x03', '\x0401', '1', '2', true, '{}'::jsonb)$$,
    (select id from rev where label = 'a')
  ),
  'replace_connector_connection accepts format 2'
);

select lives_ok(
  format(
    $$select public.replace_connector_connection(%L::uuid, 'mercury', '\x01', '\x0201', '\x03', '\x0401', '1', '3', true, '{}'::jsonb)$$,
    (select id from rev where label = 'a')
  ),
  'replace_connector_connection accepts format 3'
);

select is(
  (
    select kek_ref || ':' || envelope_version
    from public.connector_connections
    where company_id = (select id from rev where label = 'a')
      and provider = 'mercury'
  ),
  'MERCURY_KEK:3',
  'the mercury replace stores its key name and format 3'
);

select tests.authenticate_as('rev_a');
select set_config('request.jwt.claim.role', 'anon', true);

select throws_ok(
  $$select public.disconnect_connector('sumit')$$,
  'P0001',
  'forbidden',
  'disconnect_connector rejects an empty role'
);

-- These RPCs are not granted to authenticated (decision 0193): the test calls them as service_role
-- with the user's claims, and each still checks the caller's company.
set local role service_role;
select throws_ok(
  $$select public.request_connector_refresh('sumit')$$,
  'P0001',
  'forbidden',
  'request_connector_refresh rejects an empty role'
);
set local role authenticated;

select throws_ok(
  $$select public.set_import_from('sumit', '2020-01-01')$$,
  'P0001',
  'forbidden',
  'set_import_from rejects an empty role'
);

select tests.authenticate_as('rev_a');
select lives_ok(
  $$select public.set_import_from('sumit', '2020-01-01')$$,
  'the owner sets the import date'
);

select tests.authenticate_as('rev_b');
select lives_ok(
  $$select public.disconnect_connector('sumit')$$,
  'the other owner disconnects only their connector'
);
select throws_ok(
  $$select public.set_import_from('sumit', '2020-01-01')$$,
  'P0001',
  'connector is not connected',
  'the other owner cannot set this company''s import date'
);
set local role service_role;
select throws_ok(
  $$select public.request_connector_refresh('sumit')$$,
  'P0001',
  'SUMIT is no longer supported',
  'a SUMIT refresh is refused (FLOW-1384)'
);
set local role authenticated;

reset role;

select is(
  (
    select count(*)::int
    from public.connector_connections
    where company_id = (select id from rev where label = 'a')
      and provider = 'sumit'
  ),
  1,
  'the other owner leaves this SUMIT connection'
);

select is(
  (
    select import_from
    from public.connector_connections
    where company_id = (select id from rev where label = 'a')
      and provider = 'sumit'
  ),
  '2020-01-01'::date,
  'the other owner leaves this import date'
);

select is(
  (
    select count(*)::int
    from public.connector_refresh_requests
    where company_id = (select id from rev where label = 'a')
      and claimed_at is null
  ),
  0,
  'the other owner does not open a refresh for this company'
);

select tests.authenticate_as('rev_a');
select throws_ok(
  $$select * from public.party_external_refs$$,
  '42501',
  null,
  'authenticated cannot read party refs'
);

reset role;
do $$
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end
$$;

select is(
  (
    public.upsert_connector_lines(
      (select id from rev where label = 'a'),
      'sumit',
      jsonb_build_object(
        'lines', jsonb_build_array(jsonb_build_object(
          'source', 'sumit',
          'external_id', 'eng-1',
          'direction', 'expense',
          'line_status', 'posted',
          'doc_kind', 'expense',
          'pnl_role', 'project',
          'currency', 'ILS',
          'amount_original', 1000,
          'amount_negated', true,
          'doc_date', '2026-10-01',
          'description', 'מנוע',
          'vat', jsonb_build_object('amount', 0, 'status', 'unknown'),
          'provider_meta', '{}'::jsonb
        )),
        'removed_ids', '[]'::jsonb,
        'complete', false
      ),
      null,
      null
    )
  ).inserted,
  1,
  'a line with no key is inserted'
);

select is(
  (select idempotency_key from public.transactions where external_id = 'eng-1'),
  'sumit:eng-1',
  'the engine key is sumit and the external id'
);

reset role;

insert into public.transactions (
  company_id, direction, doc_kind, pnl_role, line_status,
  amount_gross, amount_net, vat_amount, vat_status,
  doc_date, source, idempotency_key, project_id, category_id, description
)
select id, 'expense', 'expense', 'project', 'posted',
  -7000, -7000, 0, 'unknown',
  current_date, 'manual', 'review:posted',
  (select id from rev where label = 'project'),
  (select id from rev where label = 'haul'),
  'נרשם'
from rev where label = 'a';

insert into public.transactions (
  company_id, direction, doc_kind, pnl_role, line_status,
  amount_gross, amount_net, vat_amount, vat_status,
  doc_date, source, idempotency_key, project_id, category_id, description
)
select id, 'expense', 'expense', 'project', 'pending',
  -3000, -3000, 0, 'unknown',
  current_date, 'manual', 'review:pending',
  (select id from rev where label = 'project'),
  (select id from rev where label = 'haul'),
  'ממתין'
from rev where label = 'a';

insert into public.transactions (
  company_id, direction, doc_kind, pnl_role, line_status,
  amount_gross, amount_net, vat_amount, vat_status,
  doc_date, source, idempotency_key, project_id, description
)
select id, 'income', 'invoice', null, 'posted',
  20000, 20000, 0, 'unknown',
  current_date, 'manual', 'review:income',
  (select id from rev where label = 'project'),
  'תקבול'
from rev where label = 'a';

insert into public.transactions (
  company_id, direction, doc_kind, pnl_role, line_status,
  amount_gross, amount_net, vat_amount, vat_status,
  doc_date, source, idempotency_key, description
)
select id, 'expense', 'expense', 'overhead', 'posted',
  -10000, -10000, 0, 'unknown',
  current_date, 'manual', 'review:overhead', 'כללי'
from rev where label = 'a';

insert into public.transactions (
  company_id, direction, doc_kind, pnl_role, line_status,
  amount_gross, amount_net, vat_amount, vat_status,
  doc_date, source, idempotency_key, description
)
select id, 'expense', 'expense', 'overhead', 'pending',
  -50000, -50000, 0, 'unknown',
  current_date, 'manual', 'review:overhead-pending', 'כללי ממתין'
from rev where label = 'a';

select tests.authenticate_as('rev_a');

select is(
  (
    public.list_project_category(
      (select id from rev where label = 'project'),
      (select id from rev where label = 'haul')
    ) ->> 'total_agorot'
  )::bigint,
  7000::bigint,
  'the category total skips the pending line'
);

select ok(
  not exists (
    select 1
    from jsonb_array_elements(
      public.list_project_category(
        (select id from rev where label = 'project'),
        (select id from rev where label = 'haul')
      ) -> 'rows'
    ) row
    where row->>'description' = 'ממתין'
  ),
  'the category rows skip the pending line'
);

select is(
  (
    select share_agorot
    from private.overhead_share((select id from rev where label = 'project'))
  ),
  10000::bigint,
  'overhead share skips the pending line'
);

reset role;

update public.transactions
set amount_gross = -2500, amount_net = -2500
where idempotency_key = 'review:posted';

select is(
  (select amount_original from public.transactions where idempotency_key = 'review:posted'),
  2500::bigint,
  'an update of the gross refills the original amount'
);

select ok(
  not has_function_privilege('authenticated', 'private.fill_amount_original()', 'execute')
  and has_function_privilege('service_role', 'private.fill_amount_original()', 'execute'),
  'authenticated cannot execute the amount trigger'
);

select * from finish();
rollback;
