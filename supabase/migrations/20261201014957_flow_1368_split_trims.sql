-- FLOW-1368. The split answers send only the fields a reader uses.
--
--   1. save_line_split, preview: each part names its category and its amount in cents, and rest: true
--      on the rest part only. The app reads the amount and the rest marker (resolvePreview); category_id
--      stays for the app build that is still live during a deploy (its schema requires it). private.
--      book_line_core was the one SQL caller that read the preview as parts input; it now keeps its own
--      parts for set_line_parts (4 below), and it calls the preview only to check them, as it always did.
--   2. save_line_split, preview: the line is read without the row lock a save takes. A preview writes
--      nothing, and book_line_core already holds the lock on an existing line. A save keeps its lock.
--   3. get_line_split: each part carries percent, project_id, project_name, rest and gross_up only
--      when set (or true, for rest and gross_up). transaction_id stays: the app build that is still
--      live during a deploy requires it in its schema. A part's memo and effect keep their rules.
--   4. book_line_core: the split's parts are the ones it built (the same category, project, sign and
--      amount the preview would have returned, in the same order); the preview is a check only.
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
-- 1. save_line_split, preview: each part names its amount, and rest on the rest part only.
-- ---------------------------------------------------------------------------
select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$  -- A preview returns what a save would store, with each part's percent, rest marker and
  -- gross_up flag, and writes nothing.
  if p_preview then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'category_id', categories[u.i],
        'project_id', projects[u.i],
        'amount_minor', amounts[u.i],
        'percent', percents[u.i],
        'rest', coalesce(u.i = rest_at, false),
        'gross_up', gross_ups[u.i]
      ) order by u.i)$a$,
  $n$  -- A preview writes nothing and returns each part's category and amount in cents, with rest: true
  -- on the rest part only (FLOW-1368). The app reads the amount and the rest marker.
  if p_preview then
    return coalesce((
      select jsonb_agg(case when u.i = rest_at
          then jsonb_build_object('category_id', categories[u.i], 'amount_minor', amounts[u.i], 'rest', true)
          else jsonb_build_object('category_id', categories[u.i], 'amount_minor', amounts[u.i]) end
        order by u.i)$n$);

-- ---------------------------------------------------------------------------
-- 2. save_line_split: a preview reads the line without the row lock a save takes.
-- ---------------------------------------------------------------------------
select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$  select t.amount_net, t.direction, t.category_id, t.project_id, t.in_pnl_override
  into line_net, line_direction, line_category, line_project, line_override
  from public.transactions t
  where t.id = p_transaction_id and t.company_id = cid and t.removed_at is null
  for update;$a$,
  $n$  -- FLOW-1368: a preview writes nothing, so it reads the line without the row lock a save takes.
  if p_preview then
    select t.amount_net, t.direction, t.category_id, t.project_id, t.in_pnl_override
    into line_net, line_direction, line_category, line_project, line_override
    from public.transactions t
    where t.id = p_transaction_id and t.company_id = cid and t.removed_at is null;
  else
    select t.amount_net, t.direction, t.category_id, t.project_id, t.in_pnl_override
    into line_net, line_direction, line_category, line_project, line_override
    from public.transactions t
    where t.id = p_transaction_id and t.company_id = cid and t.removed_at is null
    for update;
  end if;$n$);

-- ---------------------------------------------------------------------------
-- 3. get_line_split: each part's optional keys only when set.
-- ---------------------------------------------------------------------------
select pg_temp.patch('public.get_line_split(uuid)',
  $a$        'project_id', s.project_id,
        'project_name', p.name,
        'amount_minor', s.amount_minor,
        'percent', s.percent,
        'rest', s.is_rest,
        'gross_up', s.gross_up
      ) || case when s.gross_up then jsonb_build_object(
        'effect', case when c.kind::text = t.direction::text then 'contra' else 'normal' end
      ) else '{}'::jsonb end || case when s.memo is not null then jsonb_build_object('memo', s.memo) else '{}'::jsonb end) order by s.ordinal)$a$,
  $n$        'amount_minor', s.amount_minor
      ) || case when s.project_id is not null then jsonb_build_object(
        'project_id', s.project_id,
        'project_name', p.name
      ) else '{}'::jsonb end || case when s.percent is not null then jsonb_build_object('percent', s.percent) else '{}'::jsonb end
        || case when s.is_rest then jsonb_build_object('rest', true) else '{}'::jsonb end
        || case when s.gross_up then jsonb_build_object(
        'gross_up', true,
        'effect', case when c.kind::text = t.direction::text then 'contra' else 'normal' end
      ) else '{}'::jsonb end || case when s.memo is not null then jsonb_build_object('memo', s.memo) else '{}'::jsonb end) order by s.ordinal)$n$);

-- ---------------------------------------------------------------------------
-- 4. book_line_core: its own parts go to set_line_parts; the preview only checks them.
-- ---------------------------------------------------------------------------
select pg_temp.patch('private.book_line_core(uuid,text,date,text,text,jsonb,uuid,uuid)',
  $a$    parts := public.save_line_split(rid, parts, true);$a$,
  $n$    perform public.save_line_split(rid, parts, true);$n$);

drop function pg_temp.patch(text, text, text, integer);

commit;
