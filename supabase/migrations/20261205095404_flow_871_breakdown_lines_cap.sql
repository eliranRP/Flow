-- FLOW-871: get_breakdown_lines' no-key read with no limit (FLOW-1211, 20261115190314_flow_1211_breakdown_lines_lean.sql)
-- returned the whole direction with no cap. It now returns at most 5000 rows; past that it answers has_more true and
-- count, and the app (use-company-profit.ts, fetchDirectionLines) reads the direction in pages of 200, as it already
-- does for a function that pages. A read with a limit keeps its cap of 200.
-- The body is patched in place: the anchor must be found exactly once, or the migration fails. Same signature,
-- security, search_path and grants (create or replace keeps them).

begin;

set local lock_timeout = '5s';

do $cap$
declare
  def text := pg_get_functiondef('public.get_breakdown_lines(text,text,text,text,date,date,text,boolean,integer,integer,uuid)'::regprocedure);
  anchor constant text := E'    lim := 1000000000;\n';
begin
  if (char_length(def) - char_length(replace(def, anchor, ''))) / char_length(anchor) <> 1 then
    raise exception 'get_breakdown_lines is not the expected definition';
  end if;
  execute replace(def, anchor, E'    lim := 5000;\n');
end
$cap$;

commit;
