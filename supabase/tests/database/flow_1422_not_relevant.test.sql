-- FLOW-1422 (decision 0280): a project's "לא רלוונטי" marks (arv, budget) are kept on the server. An owner and an
-- editor set and clear them through set_project_not_relevant; get_project answers them to every member; a viewer
-- reads them and cannot write; another company sees nothing and cannot write; MCP set_project_not_relevant
-- replays by key and undoes, a conflict once the kind changed again. Invented data only.

begin;

select plan(24);

do $users$
begin
  perform tests.create_supabase_user('f1422_owner', 'f1422-owner@example.com');
  perform tests.create_supabase_user('f1422_editor', 'f1422-editor@example.com');
  perform tests.create_supabase_user('f1422_viewer', 'f1422-viewer@example.com');
  perform tests.create_supabase_user('f1422_other', 'f1422-other@example.com');
end
$users$;

create temp table f1422 (label text primary key, id uuid);
grant all on f1422 to authenticated, service_role;

create or replace function pg_temp.id(p_label text)
returns uuid
language sql
as $$ select id from pg_temp.f1422 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;

create or replace function pg_temp.marks(p_label text)
returns jsonb
language sql
as $$ select public.get_project(pg_temp.id(p_label), 'invoiced', null, null, false)->'not_relevant'; $$;
grant execute on function pg_temp.marks(text) to authenticated, service_role;

insert into f1422 (label, id) values
  ('co', tests.fixture_company('f1422_owner', 'F1422 Books')),
  ('editor', tests.get_supabase_uid('f1422_editor')),
  ('viewer', tests.get_supabase_uid('f1422_viewer'));

select tests.authenticate_as('f1422_owner');
select public.switch_company(pg_temp.id('co'));
do $p$ begin perform public.upsert_project(null, 'F1422 Flip', null, 'active'); end $p$;
insert into f1422 (label, id) select 'flip', id from public.projects where name = 'F1422 Flip';

-- Members as accept_invite writes them.
reset role;
insert into public.company_members (company_id, user_id, role) values
  (pg_temp.id('co'), pg_temp.id('editor'), 'editor'),
  (pg_temp.id('co'), pg_temp.id('viewer'), 'viewer');
insert into public.active_companies (user_id, company_id) values
  (pg_temp.id('editor'), pg_temp.id('co')),
  (pg_temp.id('viewer'), pg_temp.id('co'));

-- The owner: none marked reads [], a mark shows, the other kind joins it sorted, a clear takes one away.
select tests.authenticate_as('f1422_owner');
select is(pg_temp.marks('flip'), '[]'::jsonb, 'a project with no mark answers not_relevant []');
select is(
  public.set_project_not_relevant(pg_temp.id('flip'), 'budget', true),
  jsonb_build_object('project_id', pg_temp.id('flip'), 'kind', 'budget', 'marked', true, 'prior', false,
    'not_relevant', '["budget"]'::jsonb),
  'the owner marks the budget, and the answer says what it was and what it is'
);
select is(pg_temp.marks('flip'), '["budget"]'::jsonb, 'the next read has the mark');
select is(
  public.set_project_not_relevant(pg_temp.id('flip'), 'arv', true)->'not_relevant',
  '["arv", "budget"]'::jsonb,
  'a second kind joins, sorted'
);
select is(
  public.set_project_not_relevant(pg_temp.id('flip'), 'arv', true)->>'prior',
  'true',
  'marking a marked kind again changes nothing and says it was marked'
);
select is(
  public.set_project_not_relevant(pg_temp.id('flip'), 'budget', false)->'not_relevant',
  '["arv"]'::jsonb,
  'the owner clears one'
);
select is(
  public.get_project(pg_temp.id('flip'), 'invoiced')->'not_relevant',
  '["arv"]'::jsonb,
  'flow-mcp''s default answer carries the marks too'
);
select throws_ok(
  format('select public.set_project_not_relevant(%L, %L, true)', pg_temp.id('flip'), 'land'),
  'P0001', 'validation', 'a kind other than arv or budget is refused'
);
select throws_ok(
  format('select public.set_project_not_relevant(%L, %L, true)', gen_random_uuid(), 'arv'),
  'P0001', 'project not found', 'an unknown project is refused'
);

-- An editor sets and clears.
select tests.authenticate_as('f1422_editor');
select is(
  public.set_project_not_relevant(pg_temp.id('flip'), 'budget', true)->'not_relevant',
  '["arv", "budget"]'::jsonb,
  'an editor marks'
);
select is(
  public.set_project_not_relevant(pg_temp.id('flip'), 'arv', false)->'not_relevant',
  '["budget"]'::jsonb,
  'and clears'
);

-- A viewer reads and cannot write.
select tests.authenticate_as('f1422_viewer');
select is(pg_temp.marks('flip'), '["budget"]'::jsonb, 'a viewer reads the marks');
select throws_ok(
  format('select public.set_project_not_relevant(%L, %L, false)', pg_temp.id('flip'), 'budget'),
  '42501', 'forbidden', 'a viewer cannot clear a mark'
);
select throws_ok(
  format('update public.projects set not_relevant = null where id = %L', pg_temp.id('flip')),
  '42501', null, 'nor write the column directly'
);

-- Another company sees nothing and cannot write.
select tests.authenticate_as('f1422_other');
do $o$ begin perform public.create_company('F1422 Other Books', true); end $o$;
select is(public.get_project(pg_temp.id('flip'), 'invoiced', null, null, false), null, 'another company reads nothing');
select is(
  (select count(*)::integer from public.projects where id = pg_temp.id('flip')),
  0,
  'nor the project row'
);
select throws_ok(
  format('select public.set_project_not_relevant(%L, %L, false)', pg_temp.id('flip'), 'budget'),
  'P0001', 'project not found', 'nor writes a mark on it'
);

-- The column holds only the two kinds, and never an empty array.
reset role;
select throws_ok(
  format('update public.projects set not_relevant = %L where id = %L', '{}', pg_temp.id('flip')),
  '23514', null, 'an empty array is refused (none is null)'
);

-- MCP set_project_not_relevant with undo.
select public.store_mcp_credential(tests.get_supabase_uid('f1422_owner'), 'hash-f1422-write-0001', array['read','write'],
  now() + interval '90 days', 'pepper-1');
insert into f1422 (label, id) select 'write', id from private.mcp_credentials where token_hash = 'hash-f1422-write-0001';

create or replace function pg_temp.as_mcp(p_label text)
returns void
language plpgsql
as $$
declare
  uid uuid := tests.get_supabase_uid('f1422_owner');
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', uid, 'role', 'authenticated', 'aal', 'aal1', 'mcp_tid', pg_temp.id(p_label))::text, true);
end;
$$;
grant execute on function pg_temp.as_mcp(text) to authenticated, service_role;

create temp table f1422_out (label text primary key, body jsonb);
grant all on f1422_out to authenticated, service_role;

select pg_temp.as_mcp('write');
insert into f1422_out (label, body) values
  ('mark', public.mcp_set_project_not_relevant('f1422-mark-1', pg_temp.id('flip'), 'arv', true));
select is(
  (select (body->'data') - 'id' from f1422_out where label = 'mark'),
  jsonb_build_object('project_id', pg_temp.id('flip'), 'kind', 'arv', 'marked', true, 'prior', false,
    'not_relevant', '["arv", "budget"]'::jsonb, 'undo_kind', 'project_not_relevant'),
  'MCP marks the ARV and answers with its undo kind'
);
select is(
  public.mcp_set_project_not_relevant('f1422-mark-1', pg_temp.id('flip'), 'arv', true),
  (select body from f1422_out where label = 'mark'),
  'the same key replays the answer'
);
select is(
  public.mcp_set_project_not_relevant('f1422-mark-2', pg_temp.id('flip'), 'land', true)->'error'->>'code',
  'validation',
  'an unknown kind is validation'
);
select is(
  public.mcp_undo('f1422-undo-1', 'project_not_relevant', (select (body->'data'->>'id')::uuid from f1422_out where label = 'mark'))->>'ok',
  'true',
  'undo takes the mark back'
);
select is(pg_temp.marks('flip'), '["budget"]'::jsonb, 'and the ARV is not marked again');

-- Undo after the kind changed again is a conflict.
insert into f1422_out (label, body) values
  ('clear', public.mcp_set_project_not_relevant('f1422-clear-1', pg_temp.id('flip'), 'budget', false));
select tests.authenticate_as('f1422_owner');
select public.set_project_not_relevant(pg_temp.id('flip'), 'budget', true);
select pg_temp.as_mcp('write');
select is(
  public.mcp_undo('f1422-undo-2', 'project_not_relevant', (select (body->'data'->>'id')::uuid from f1422_out where label = 'clear'))->'error'->>'code',
  'conflict',
  'an undo once the mark changed again is a conflict'
);

select * from finish();
rollback;
