-- FLOW-868 (the weekly security scan, 2026-12-05; the owner's choice the same day): the four audit-trail
-- reads answer the members audit_log's select policy admits, the owner and an editor
-- (private.current_company_id()); the database refuses a viewer with forbidden (42501), and the MCP tool
-- reports that as refused (tools_audit.ts).
-- FLOW-1383 scoped them to private.readable_company_id(), which also admits a viewer. Decision 0272
-- item 10 is corrected to match.
--
-- public.mcp_audit_log, public.mcp_record_history, public.mcp_verify_audit_trail and
-- public.mcp_changes_after_close are patched in place: the one call to readable_company_id() in each
-- becomes current_company_id(). Signatures, owners, grants and everything else stay as they are.
-- Nothing is rewritten. This file is one transaction.

begin;

set local lock_timeout = '5s';

create or replace function pg_temp.anchor_count(p_def text, p_anchor text)
returns integer
language sql
immutable
as $$ select (length(p_def) - length(replace(p_def, p_anchor, ''))) / length(p_anchor); $$;

-- Replaces each anchor (found exactly once) in a function's definition and runs the result.
create or replace function pg_temp.patch(p_fn text, p_from text[], p_to text[])
returns void
language plpgsql
as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
  i integer;
begin
  for i in 1 .. cardinality(p_from) loop
    if pg_temp.anchor_count(def, p_from[i]) <> 1 then
      raise exception '% is not the expected definition (anchor %)', p_fn, i;
    end if;
    def := replace(def, p_from[i], p_to[i]);
  end loop;
  execute def;
end;
$$;

select pg_temp.patch('public.mcp_audit_log(text, uuid, text, text, date, date, integer, integer)',
  array['cid uuid := private.readable_company_id();'], array['cid uuid := private.current_company_id();']);
select pg_temp.patch('public.mcp_record_history(uuid, integer)',
  array['cid uuid := private.readable_company_id();'], array['cid uuid := private.current_company_id();']);
select pg_temp.patch('public.mcp_verify_audit_trail()',
  array['cid uuid := private.readable_company_id();'], array['cid uuid := private.current_company_id();']);
select pg_temp.patch('public.mcp_changes_after_close(integer, integer)',
  array['cid uuid := private.readable_company_id();'], array['cid uuid := private.current_company_id();']);

-- Privileges, restated as they are.
revoke all on function public.mcp_audit_log(text, uuid, text, text, date, date, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_audit_log(text, uuid, text, text, date, date, integer, integer) to authenticated;
revoke all on function public.mcp_record_history(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_record_history(uuid, integer) to authenticated;
revoke all on function public.mcp_verify_audit_trail() from public, anon, authenticated, service_role;
grant execute on function public.mcp_verify_audit_trail() to authenticated;
revoke all on function public.mcp_changes_after_close(integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_changes_after_close(integer, integer) to authenticated;

-- The helpers are session-wide: a later migration in the same session can make its own.
drop function pg_temp.patch(text, text[], text[]);
drop function pg_temp.anchor_count(text, text);

commit;
