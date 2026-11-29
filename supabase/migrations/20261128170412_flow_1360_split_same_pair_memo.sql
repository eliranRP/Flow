-- FLOW-1360. A line splits into two or more parts on the same category and project, and each part
-- carries an optional memo.
--
--   1. public.legs gains part_memo (a split part's own memo, 1 to 200 characters).
--   2. save_line_split takes a memo per part (a string, or null for none; trimmed) and no longer
--      refuses a repeated category and project pair. Each part stays its own leg, so the P&L per
--      category and project is the sum of its parts, as before.
--   3. private.set_line_parts drops its 'duplicate part' guard and writes the memo.
--   4. The readers carry the memo: private.split_parts (memo), get_line_split (memo on every part),
--      private.line_split_parts and line_split_parts_full (memo only when set, so a write stored
--      before this change still matches its line and undoes as before).
--   5. Undo of a split, a category move and its undo keep each part's memo.
--   6. A category move (merge) no longer refuses a line with a part in each category.
--
-- The functions are patched in place from their live definitions: each anchor must appear exactly
-- as often as expected, or the migration aborts.

begin;

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The memo column.
-- ---------------------------------------------------------------------------
alter table public.legs
  add column part_memo text;

-- NOT VALID, then VALIDATE: the scan runs under SHARE UPDATE EXCLUSIVE, not ACCESS EXCLUSIVE.
alter table public.legs
  add constraint legs_part_memo check (
    part_memo is null or (split_part and char_length(part_memo) between 1 and 200)
  ) not valid;
alter table public.legs validate constraint legs_part_memo;

comment on column public.legs.part_memo is
  'FLOW-1360. The memo the person gave a split part (1 to 200 characters), or null.';

-- ---------------------------------------------------------------------------
-- 2. The read view gains memo (a new last column, so the view is replaced in place).
-- ---------------------------------------------------------------------------
create or replace view private.split_parts with (security_invoker = true) as
  select l.company_id, l.transaction_id, l.part_ordinal as ordinal, l.category_id,
    case when l.project_explicit then l.project_id end as project_id,
    abs(l.amount_minor) as amount_minor, l.gross_up, l.draft, l.id as leg_id,
    l.part_percent as percent, l.part_rest as is_rest, l.part_memo as memo
  from public.legs l
  where l.split_part;

-- ---------------------------------------------------------------------------
-- 3. The patch helper: replaces an anchor in a function's live definition.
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
-- 4. save_line_split: memo per part, and the same pair may repeat.
-- ---------------------------------------------------------------------------
select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$  pick record;
begin$a$,
  $n$  pick record;
  memos text[] := '{}';
begin$n$);

select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$where k not in ('category_id', 'project_id', 'amount_minor', 'percent', 'rest', 'gross_up', 'effect')$a$,
  $n$where k not in ('category_id', 'project_id', 'amount_minor', 'percent', 'rest', 'gross_up', 'effect', 'memo')$n$);

select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$    gross_up := coalesce((item->>'gross_up')::boolean, false);$a$,
  $n$    -- FLOW-1360: a memo is a string of 1 to 200 characters once trimmed, or null for none.
    if item ? 'memo' and jsonb_typeof(item->'memo') <> 'null' and (
      jsonb_typeof(item->'memo') <> 'string'
      or char_length(btrim(item->>'memo')) not between 1 and 200
    ) then
      raise exception 'validation';
    end if;
    memos := array_append(memos, nullif(btrim(item->>'memo'), ''));

    gross_up := coalesce((item->>'gross_up')::boolean, false);$n$);

select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$
    -- FLOW-949 (0207): one normal and one gross-up part per category and project.
    pair := category::text || '|' || coalesce(coalesce(project, line_project)::text, '')
      || case when gross_up then '|gross_up' else '' end;
    if pair = any(seen) then
      raise exception 'same category and project twice';
    end if;
    seen := seen || pair;
$a$,
  $n$
    -- FLOW-1360: parts may repeat a category and project pair; each part is its own leg.
$n$);

select pg_temp.patch('public.save_line_split(uuid,jsonb,boolean)',
  $a$        'gross_up', gross_ups[u.i]
$a$,
  $n$        'gross_up', gross_ups[u.i],
        'memo', memos[u.i]
$n$, 2);

-- ---------------------------------------------------------------------------
-- 5. set_line_parts: no duplicate guard, and the memo is written.
-- ---------------------------------------------------------------------------
select pg_temp.patch('private.set_line_parts(uuid,uuid,jsonb)',
  $a$  if exists (
    select 1 from jsonb_array_elements(coalesce(p_parts, '[]'::jsonb)) e
    group by (e->>'category_id'), (e->>'project_id'), coalesce((e->>'gross_up')::boolean, false)
    having count(*) > 1
  ) then
    raise exception 'duplicate part' using errcode = '23505';
  end if;
$a$,
  '');

select pg_temp.patch('private.set_line_parts(uuid,uuid,jsonb)',
  $a$draft, part_percent, part_rest)$a$,
  $n$draft, part_percent, part_rest, part_memo)$n$);

select pg_temp.patch('private.set_line_parts(uuid,uuid,jsonb)',
  $a$    (e->>'percent')::numeric, coalesce((e->>'is_rest')::boolean, false)
$a$,
  $n$    (e->>'percent')::numeric, coalesce((e->>'is_rest')::boolean, false),
    nullif(btrim(e->>'memo'), '')
$n$);

-- ---------------------------------------------------------------------------
-- 5b. post_lines rebuilds a line's legs on every posting: a part leg keeps its memo.
-- ---------------------------------------------------------------------------
select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$      l.part_percent, l.part_rest
    from public.legs l$a$,
  $n$      l.part_percent, l.part_rest, l.part_memo
    from public.legs l$n$);

select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$null::numeric as part_percent, false as part_rest,$a$,
  $n$null::numeric as part_percent, false as part_rest, null::text as part_memo,$n$);

select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$p.id, p.part_percent, p.part_rest, p.created_at$a$,
  $n$p.id, p.part_percent, p.part_rest, p.part_memo, p.created_at$n$);

select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$false, null::uuid, null::numeric, false, null::timestamptz$a$,
  $n$false, null::uuid, null::numeric, false, null::text, null::timestamptz$n$);

select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$r.leg_id, r.part_percent, r.part_rest, r.created_at$a$,
  $n$r.leg_id, r.part_percent, r.part_rest, r.part_memo, r.created_at$n$);

-- The bank, journal and VAT rows: no leg id, percent, rest, memo or created_at.
select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$false, false, false, null, null, null, false, false, null, null, false, null
$a$,
  $n$false, false, false, null, null, null, false, false, null, null, false, null, null
$n$, 3);

select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$needs_review, draft, part_percent, part_rest)$a$,
  $n$needs_review, draft, part_percent, part_rest, part_memo)$n$);

select pg_temp.patch('private.post_lines(uuid,uuid[])',
  $a$    e.part_percent, e.part_rest
  from entries e$a$,
  $n$    e.part_percent, e.part_rest, e.part_memo
  from entries e$n$);

-- ---------------------------------------------------------------------------
-- 6. The readers.
-- ---------------------------------------------------------------------------
-- The memo key only when set: a write stored before FLOW-1360 compares equal to its line.
create or replace function private.line_split_parts(p_transaction_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'category_id', s.category_id,
    'project_id', s.project_id,
    'amount_minor', s.amount_minor,
    'gross_up', s.gross_up
  ) || case when s.memo is not null then jsonb_build_object('memo', s.memo) else '{}'::jsonb end
  order by s.ordinal), '[]'::jsonb)
  from private.split_parts s
  where s.transaction_id = p_transaction_id;
$$;

create or replace function private.line_split_parts_full(p_transaction_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'category_id', s.category_id,
    'project_id', s.project_id,
    'amount_minor', s.amount_minor,
    'percent', s.percent,
    'is_rest', s.is_rest,
    'gross_up', s.gross_up
  ) || case when s.memo is not null then jsonb_build_object('memo', s.memo) else '{}'::jsonb end
  order by s.ordinal), '[]'::jsonb)
  from private.split_parts s
  where s.transaction_id = p_transaction_id;
$$;

select pg_temp.patch('public.get_line_split(uuid)',
  $a$        'gross_up', s.gross_up
      ) || case when s.gross_up$a$,
  $n$        'gross_up', s.gross_up,
        'memo', s.memo
      ) || case when s.gross_up$n$);

-- ---------------------------------------------------------------------------
-- 7. Undo and category moves keep the memo.
-- ---------------------------------------------------------------------------
select pg_temp.patch('private.undo_line_split_write(uuid,private.mcp_writes)',
  $a$        'gross_up', coalesce((b.part->>'gross_up')::boolean, false)
      ) order by b.ord)$a$,
  $n$        'gross_up', coalesce((b.part->>'gross_up')::boolean, false),
        'memo', b.part->>'memo'
      ) order by b.ord)$n$);

select pg_temp.patch('private.category_move(uuid,uuid,uuid)',
  $a$        'gross_up', s.gross_up
      ) order by s.ordinal)$a$,
  $n$        'gross_up', s.gross_up,
        'memo', s.memo
      ) order by s.ordinal)$n$);

select pg_temp.patch('private.category_move_undo(uuid,uuid)',
  $a$        'gross_up', s.gross_up
      ) order by s.ordinal)$a$,
  $n$        'gross_up', s.gross_up,
        'memo', s.memo
      ) order by s.ordinal)$n$);

-- ---------------------------------------------------------------------------
-- 8. A category move no longer refuses a line whose parts would then repeat a pair.
-- ---------------------------------------------------------------------------
select pg_temp.patch('private.category_move(uuid,uuid,uuid)',
  $a$  -- A line with a part on each category, on one project and both gross-up or both not, cannot
  -- take the move: the two would be one part.
  if exists (
    select 1
    from private.split_parts f
    join private.split_parts s
      on s.transaction_id = f.transaction_id
      and s.category_id = p_into
      and s.project_id is not distinct from f.project_id
      and s.gross_up = f.gross_up
    where f.company_id = p_company_id and f.category_id = p_from
  ) then
    raise exception 'a split line has both categories';
  end if;

$a$,
  '');

drop function pg_temp.patch(text, text, text, integer);

commit;
