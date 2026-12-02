-- FLOW-1377. get_transaction carries a split line's parts, so the transaction page needs no second read.
--
-- Since FLOW-1374 the transaction page lists a split line's parts under the line, fed by get_line_split:
-- a second request on every transaction page, split or not, and the list drew nothing until it answered,
-- so a split line's parts appeared late and pushed the journal and the bank details down. Stepping to the
-- next or previous line showed the same jump (the step warmed only get_transaction).
--
-- The owner's pick, 2026-12-02: carry a split line's parts in get_transaction. get_transaction adds
--   "line_split": { "parts": [...], "parts_match": true|false }
-- for a line that has split parts, and nothing at all (no key, not even null) for any other line, the
-- "only when set" rule of FLOW-1366 and FLOW-1368. The parts are get_line_split's own (the same function
-- builds them, so the shape and the trims cannot drift); its transaction_id, currency and line_minor are
-- left out, since get_transaction already carries the line's id, currency and amount. The app seeds its
-- ["line-split", id] read from this answer, so the page and the split editor ask get_line_split no more.
--
-- Old tabs keep working during a deploy: the migration lands before the app, and an app build that does
-- not know "line_split" ignores the added key (the schema is not strict). flow-mcp's get_expense keeps its
-- own get_line_split read and sets its own line_split after the row, so its output is unchanged.
--
-- get_transaction is patched in place from its live definition, so its signature, volatility, security,
-- search_path, grants and comment stay as they are. The anchor must appear exactly once, or the
-- migration aborts.

begin;

set local lock_timeout = '5s';

create function pg_temp.patch(p_fn text, p_anchor text, p_with text, p_times integer default 1)
returns void
language plpgsql
as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
  found integer := (char_length(def) - char_length(replace(def, p_anchor, ''))) / char_length(p_anchor);
begin
  if found <> p_times then
    raise exception '% is not the expected definition (% of %)', p_fn, found, p_times;
  end if;
  execute replace(def, p_anchor, p_with);
end;
$$;

select pg_temp.patch('public.get_transaction(uuid)',
  $a$    ), '[]'::jsonb)
  )
  from public.transactions t
  left join public.projects p on p.id = t.project_id$a$,
  $n$    ), '[]'::jsonb)
  ) || case
    -- FLOW-1377: a split line's parts, as get_line_split reads them, and nothing for any other line.
    when exists (select 1 from private.split_parts sp where sp.transaction_id = t.id) then jsonb_build_object(
      'line_split', public.get_line_split(t.id) - 'transaction_id' - 'currency' - 'line_minor'
    )
    else '{}'::jsonb
  end
  from public.transactions t
  left join public.projects p on p.id = t.project_id$n$);

drop function pg_temp.patch(text, text, text, integer);

commit;
