-- FLOW-1366. A split part carries its memo only when it has one.
--
-- Since FLOW-1360, the preview answer of save_line_split and get_line_split put "memo": null on every
-- part that has no memo. The preview's memo is never read (the editor strips it from the request, and
-- resolvePreview reads only the amounts), so the preview drops the key. A save still passes each
-- part's memo to set_line_parts. get_line_split adds memo only when it is set, as
-- private.line_split_parts and line_split_parts_full already do.
--
-- Each function is patched in place from its live definition, so its signature, volatility, security,
-- search_path, grants and comment stay as they are. Each anchor must appear exactly as often as
-- expected, or the migration aborts.

begin;

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- The patch helper: replaces an anchor in a function's live definition.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 1. save_line_split, preview: the part's memo is not in the answer. The save path keeps it.
-- ---------------------------------------------------------------------------
select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$        'gross_up', gross_ups[u.i],
        'memo', memos[u.i]
      ) order by u.i)
      from generate_series(1, n) as u(i)
      where amounts[u.i] > 0
    ), '[]'::jsonb);
  end if;$a$,
  $n$        'gross_up', gross_ups[u.i]
      ) order by u.i)
      from generate_series(1, n) as u(i)
      where amounts[u.i] > 0
    ), '[]'::jsonb);
  end if;$n$);

-- ---------------------------------------------------------------------------
-- 2. get_line_split: memo on a part only when it is set.
-- ---------------------------------------------------------------------------
select pg_temp.patch('public.get_line_split(uuid)',
  $a$        'gross_up', s.gross_up,
        'memo', s.memo
      ) || case when s.gross_up$a$,
  $n$        'gross_up', s.gross_up
      ) || case when s.gross_up$n$);

select pg_temp.patch('public.get_line_split(uuid)',
  $a$      ) else '{}'::jsonb end) order by s.ordinal)$a$,
  $n$      ) else '{}'::jsonb end || case when s.memo is not null then jsonb_build_object('memo', s.memo) else '{}'::jsonb end) order by s.ordinal)$n$);

drop function pg_temp.patch(text, text, text, integer);

commit;
