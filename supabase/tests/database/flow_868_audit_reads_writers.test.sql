-- FLOW-868 (the weekly security scan, 2026-12-05; the owner's choice the same day): the audit-trail reads
-- answer the owner and an editor, as the audit_log select policy does; a viewer is refused. Invented data only.
-- Covers public.mcp_audit_log, public.mcp_record_history, public.mcp_verify_audit_trail, public.mcp_changes_after_close

begin;

select plan(13);

do $users$
begin
  perform tests.create_supabase_user('f868_owner', 'f868-owner@example.com');
  perform tests.create_supabase_user('f868_editor', 'f868-editor@example.com');
  perform tests.create_supabase_user('f868_viewer', 'f868-viewer@example.com');
  perform tests.create_supabase_user('f868_demo_viewer', 'f868-demo-viewer@example.com');
end
$users$;

create temp table f868 (label text primary key, id uuid);
grant all on f868 to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
as $$ select id from pg_temp.f868 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

insert into f868 (label, id) values
  ('co', tests.fixture_company('f868_owner', 'F868 Books')),
  ('editor', tests.get_supabase_uid('f868_editor')),
  ('viewer', tests.get_supabase_uid('f868_viewer')),
  ('demo', tests.fixture_company('f868_owner', 'F868 Demo', true)),
  ('demo_viewer', tests.get_supabase_uid('f868_demo_viewer'));

select tests.authenticate_as('f868_owner');
select public.switch_company(pg_temp.id('co'));
do $p$ begin perform public.upsert_project(null, 'F868 Flip', null, 'active'); end $p$;

-- Members as accept_invite writes them.
reset role;
insert into public.company_members (company_id, user_id, role) values
  (pg_temp.id('co'), pg_temp.id('editor'), 'editor'),
  (pg_temp.id('co'), pg_temp.id('viewer'), 'viewer');
insert into public.company_viewers (user_id, company_id) values (pg_temp.id('demo_viewer'), pg_temp.id('demo'));
insert into f868 (label, id) values ('proj', (select id from public.projects where company_id = pg_temp.id('co') and name = 'F868 Flip'));
insert into public.active_companies (user_id, company_id) values
  (pg_temp.id('editor'), pg_temp.id('co')),
  (pg_temp.id('viewer'), pg_temp.id('co'));

-- A viewer is refused by all four.
select tests.authenticate_as('f868_viewer');
select throws_ok($$ select public.mcp_audit_log() $$, '42501', 'forbidden', 'a viewer cannot read the audit log');
select throws_ok($$ select public.mcp_record_history(gen_random_uuid()) $$, '42501', 'forbidden',
  'a viewer cannot read a line''s history');
select throws_ok($$ select public.mcp_verify_audit_trail() $$, '42501', 'forbidden',
  'a viewer cannot verify the audit trail');
select throws_ok($$ select public.mcp_changes_after_close() $$, '42501', 'forbidden',
  'a viewer cannot read the changes after close');

-- A demo company's viewer is refused too: the read no longer falls back to the demo company.
select tests.authenticate_as('f868_demo_viewer');
select throws_ok($$ select public.mcp_audit_log() $$, '42501', 'forbidden', 'a demo viewer cannot read the audit log');

-- An editor reads all four.
select tests.authenticate_as('f868_editor');
select ok(jsonb_array_length(public.mcp_audit_log() -> 'entries') > 0, 'an editor reads the audit log');
select is(public.mcp_record_history(pg_temp.id('proj')) ->> 'transaction_id', pg_temp.id('proj')::text, 'an editor reads a line''s history');
select is(public.mcp_verify_audit_trail() ->> 'company_id', pg_temp.id('co')::text, 'an editor verifies the audit trail');
select lives_ok($$ select public.mcp_changes_after_close() $$, 'an editor reads the changes after close');

-- The owner still reads all four.
select tests.authenticate_as('f868_owner');
select ok(jsonb_array_length(public.mcp_audit_log() -> 'entries') > 0, 'the owner reads the audit log');
select is(public.mcp_record_history(pg_temp.id('proj')) ->> 'transaction_id', pg_temp.id('proj')::text, 'the owner reads a line''s history');
select is(public.mcp_verify_audit_trail() ->> 'company_id', pg_temp.id('co')::text, 'the owner verifies the audit trail');
select lives_ok($$ select public.mcp_changes_after_close() $$, 'the owner reads the changes after close');

select * from finish();
rollback;
