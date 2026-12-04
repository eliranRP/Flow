-- FLOW-1422. A project's "לא רלוונטי" marks are kept on the server, so every device and member sees them. Decision 0280.
--
-- FLOW-1419 (decision 0279) kept the marks in the device's localStorage (`flow.not-relevant.project:<id>`): a renovation's
-- ARV (it puts away the missing-arv and arv-estimate attention cards) and a project's budget (the no-budget card). The
-- owner picked on 2026-12-04: save them on the server.
--
-- 1. projects.not_relevant: the marked kinds, a subset of {arv, budget}, sorted; null when none (never an empty array).
--    Nullable, so a project row kept before this column (an MCP project_delete undo puts it back with
--    jsonb_populate_record) still fits. The projects' RLS and grants are unchanged: every member reads it (select is
--    readable_company_id), and only the write below changes it (authenticated has select only on projects).
-- 2. set_project_not_relevant(project, kind, marked): the app's write. The members who may edit the project write it
--    (current_company_id: owner or editor); a viewer is refused as set_project_group refuses one ('forbidden', 42501).
--    It is not a dated booking, so the books' lock does not apply. Returns the kind, the mark before and the marks after.
-- 3. get_project answers 'not_relevant' (an array, [] when none) beside group_id, in the lean read the app asks and in
--    flow-mcp's default alike. Add-only: no other key moves, and an app tab from before this deploy ignores the key.
-- 4. MCP set_project_not_relevant (mcp_set_project_not_relevant): the idempotency key and the write gate; undo kind
--    project_not_relevant with the write's id puts the mark before back, a conflict once that kind changed again.
--
-- get_project and mcp_undo are patched in place from their live definitions, so signatures, volatility, security,
-- search_path and grants stay as they are. Each anchor must appear exactly once, or the migration aborts. A device's old
-- localStorage marks are not moved: the app stops reading them (decision 0280).

begin;

set local lock_timeout = '5s';

alter table public.projects add column not_relevant text[];
alter table public.projects add constraint projects_not_relevant_kinds
  check (not_relevant <@ array['arv', 'budget']::text[] and cardinality(not_relevant) > 0);

comment on column public.projects.not_relevant is
  'FLOW-1422. The kinds marked "לא רלוונטי" on this project (arv, budget), sorted; null when none. Decision 0280.';

-- 2. The app's write.
create function public.set_project_not_relevant(p_project_id uuid, p_kind text, p_marked boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
  before text[];
  after text[];
begin
  cid := private.current_company_id();
  if cid is null then
    if private.is_read_only() then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    raise exception 'no company';
  end if;
  if p_project_id is null or p_kind is null or p_kind not in ('arv', 'budget') or p_marked is null then
    raise exception 'validation';
  end if;
  select coalesce(p.not_relevant, array[]::text[]) into before
  from public.projects p
  where p.id = p_project_id and p.company_id = cid
  for update;
  if not found then
    raise exception 'project not found';
  end if;
  if p_marked then
    after := array(select distinct k from unnest(before || p_kind) k order by k);
  else
    after := array_remove(before, p_kind);
  end if;
  update public.projects p
  set not_relevant = nullif(after, array[]::text[])
  where p.id = p_project_id and p.company_id = cid
    and p.not_relevant is distinct from nullif(after, array[]::text[]);
  return jsonb_build_object(
    'project_id', p_project_id,
    'kind', p_kind,
    'marked', p_marked,
    'prior', p_kind = any (before),
    'not_relevant', to_jsonb(after)
  );
end;
$$;

revoke all on function public.set_project_not_relevant(uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_project_not_relevant(uuid, text, boolean) to authenticated;

-- 3. get_project answers the marks.
create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$
  select (length(p_def) - length(replace(p_def, p_anchor, ''))) / nullif(length(p_anchor), 0);
$$;

do $patch$
declare
  def text;
  anchor constant text := $a$    'group_id', p.group_id,
$a$;
begin
  def := pg_get_functiondef('public.get_project(uuid,text,date,date,boolean)'::regprocedure);
  if pg_temp.anchor_count(def, anchor) <> 1 then
    raise exception 'get_project is not the expected definition';
  end if;
  execute replace(def, anchor, anchor || $n$    'not_relevant', coalesce(to_jsonb(p.not_relevant), '[]'::jsonb),
$n$);
end
$patch$;

-- 4. MCP set_project_not_relevant.
create function public.mcp_set_project_not_relevant(p_idempotency_key text, p_project_id uuid, p_kind text,
  p_marked boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gate jsonb;
  token uuid;
  hash text;
  prior jsonb;
  written jsonb;
  response jsonb;
  write_id uuid;
begin
  if p_idempotency_key is null
    or char_length(p_idempotency_key) < 1
    or char_length(p_idempotency_key) > 128
    or p_project_id is null
    or p_kind is null
    or p_kind not in ('arv', 'budget')
    or p_marked is null
  then
    return private.mcp_error('validation', 'validation');
  end if;

  gate := private.mcp_require_writer();
  if gate->>'ok' is distinct from 'true' then
    return gate;
  end if;
  token := (gate->>'token_id')::uuid;
  hash := 'project_not_relevant|' || p_project_id::text || '|' || p_kind || '|' || p_marked::text;
  prior := private.mcp_idempotency_lookup(token, p_idempotency_key, hash);
  if prior->>'state' = 'replay' then
    return prior->'response';
  end if;
  if prior->>'state' = 'conflict' then
    return private.mcp_error('conflict', 'conflict');
  end if;

  begin
    written := public.set_project_not_relevant(p_project_id, p_kind, p_marked);
    -- clock_timestamp, so two writes in one transaction still undo newest first.
    insert into private.mcp_writes (token_id, user_id, project_id, kind, prior, created_at)
    values (token, auth.uid(), p_project_id, 'project_not_relevant',
      jsonb_build_object('kind', p_kind, 'before', written->'prior', 'written', to_jsonb(p_marked)),
      clock_timestamp())
    returning id into write_id;
    response := jsonb_build_object(
      'ok', true,
      'data', jsonb_build_object(
        'project_id', p_project_id,
        'kind', p_kind,
        'marked', p_marked,
        'prior', written->'prior',
        'not_relevant', written->'not_relevant',
        'undo_kind', 'project_not_relevant',
        'id', write_id
      )
    );
  exception
    when deadlock_detected or serialization_failure or lock_not_available then
      return private.mcp_error('unavailable', 'retry');
    when others then
      if sqlerrm = 'validation' then
        response := private.mcp_error('validation', 'validation');
      elsif sqlerrm = 'project not found' then
        response := private.mcp_error('not_found', sqlerrm);
      else
        response := private.mcp_refused(sqlerrm);
      end if;
  end;

  perform private.mcp_idempotency_store(token, p_idempotency_key, hash, response);
  return response;
end;
$$;

revoke all on function public.mcp_set_project_not_relevant(text, uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.mcp_set_project_not_relevant(text, uuid, text, boolean) to authenticated;

-- The undo of one write: the kind's mark changed since the write is a conflict; else the mark before goes back.
create function private.undo_project_not_relevant(p_company uuid, p_write private.mcp_writes)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur text[];
begin
  select coalesce(p.not_relevant, array[]::text[]) into cur
  from public.projects p
  where p.id = p_write.project_id and p.company_id = p_company
  for update;
  if not found then
    return private.mcp_error('not_found', 'not found');
  end if;
  if to_jsonb((p_write.prior->>'kind') = any (cur)) is distinct from p_write.prior->'written' then
    return private.mcp_error('conflict', 'conflict');
  end if;
  perform public.set_project_not_relevant(p_write.project_id, p_write.prior->>'kind', (p_write.prior->>'before')::boolean);
  update private.mcp_writes set undone_at = clock_timestamp() where id = p_write.id and undone_at is null;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('kind', p_write.kind, 'id', p_write.id));
end;
$$;

revoke all on function private.undo_project_not_relevant(uuid, private.mcp_writes) from public, anon, authenticated, service_role;

-- The undo log takes the kind project_not_relevant.
do $kinds$
declare
  def text;
begin
  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_kind_check');
  if pg_temp.anchor_count(def, ']))') <> 1 then
    raise exception 'mcp_writes_kind_check is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_kind_check';
  execute 'alter table private.mcp_writes add constraint mcp_writes_kind_check '
    || replace(def, ']))', $n$, 'project_not_relevant'::text]))$n$);

  def := (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'private.mcp_writes'::regclass and conname = 'mcp_writes_target');
  if right(def, 1) <> ')' then
    raise exception 'mcp_writes_target is not the expected definition';
  end if;
  execute 'alter table private.mcp_writes drop constraint mcp_writes_target';
  execute 'alter table private.mcp_writes add constraint mcp_writes_target '
    || left(def, length(def) - 1)
    || $n$ OR ((kind = 'project_not_relevant'::text) AND (project_id IS NOT NULL) AND (prior ? 'kind'::text) AND (prior ? 'before'::text) AND (prior ? 'written'::text)))$n$;
end
$kinds$;

-- mcp_undo takes project_not_relevant, found by the write's id.
do $undo$
declare
  def text;
  a_kinds constant text := $a$p_kind not in ($a$;
  a_lookup constant text := $a$(p_kind = 'supplier_category' and w.kind = 'supplier_category' and w.transaction_id = p_id)$a$;
  a_branch constant text := $a$    elsif p_kind = 'supplier_category' then$a$;
begin
  def := pg_get_functiondef('public.mcp_undo(text,text,uuid)'::regprocedure);
  if pg_temp.anchor_count(def, a_kinds) <> 1 or pg_temp.anchor_count(def, a_lookup) <> 1
    or pg_temp.anchor_count(def, a_branch) <> 1 then
    raise exception 'mcp_undo is not the expected definition';
  end if;
  def := replace(def, a_kinds, $n$p_kind not in ('project_not_relevant', $n$);
  def := replace(def, a_lookup, a_lookup || $n$
        or (p_kind = 'project_not_relevant' and w.kind = 'project_not_relevant' and w.id = p_id)$n$);
  def := replace(def, a_branch, $n$    elsif p_kind = 'project_not_relevant' then
      -- FLOW-1422: the mark goes back while the kind reads as the write left it.
      response := private.undo_project_not_relevant(cid, rec);
$n$ || a_branch);
  execute def;
end
$undo$;

drop function pg_temp.anchor_count(text, text);

commit;
