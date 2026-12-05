-- FLOW-875: FLOW-872 made set_payment_recurring answer written_at (the app's undo sends it back). mcp_set_line_recurring
-- passes that answer on as its data, less the fields only the app uses; written_at is one of them (the MCP undo keeps
-- its own write), so it leaves the tool's answer as prior_ends_on does. The body is patched in place: the anchor must be
-- found exactly once, or the migration fails. Same signature, security and grants.

begin;

set local lock_timeout = '5s';

do $patch$
declare
  def text := pg_get_functiondef('public.mcp_set_line_recurring'::regproc);
  anchor constant text := $a$(written - 'prior_override' - 'override_project_id' - 'prior_ends_on')$a$;
begin
  if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'mcp_set_line_recurring is not the expected definition';
  end if;
  execute replace(def, anchor, $n$(written - 'prior_override' - 'override_project_id' - 'prior_ends_on' - 'written_at')$n$);
end
$patch$;

commit;
