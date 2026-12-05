-- FLOW-872: two follow-ups of FLOW-865 (20261128164027_flow_865_recurring_undo_end_date_rest.sql).
-- 1. answer_recurring_handover: a yes that clears the new charge's passed end date keeps the time it did so in
--    recurring_handovers.to_ends_on_prior_at, and a repeated yes keeps the first one's (as it keeps its date). Taking
--    the yes back puts the date back only when the owner's word on it is not newer than that time. Before, it read
--    set_at, which a repeated yes moves on, so an end date the owner cleared between the two answers came back.
--    A row from before this column reads set_at, as before.
-- 2. set_payment_recurring also answers written_at: the time of its write. public.undo_payment_recurring(p_id,
--    p_recurring, p_ends_on, p_written_at, p_project_id) is the app's ביטול of a switch in one call: it puts the
--    switch back to p_recurring (and, turning it on, keeps an end date the switch would clear), then puts back
--    p_ends_on (the end date the undone write cleared) only when the charge has no end date and its end date was
--    not written or cleared after p_written_at, the same rule as the MCP undo of kind line_recurring.
-- The patched functions keep their signatures and grants; each anchor is found exactly once or the migration
-- fails. One new column, no rows rewritten. authenticated executes the new function (an owner or an editor writes).

begin;

set local lock_timeout = '5s';

alter table public.recurring_handovers add column to_ends_on_prior_at timestamptz;
comment on column public.recurring_handovers.to_ends_on_prior_at is
  'FLOW-872. When the yes cleared to_ends_on_prior (a repeated yes keeps the first one''s): taking the yes back puts the date back unless the owner''s word on it came after this. Null: none, or a row from before FLOW-872 (set_at is read).';

create or replace function pg_temp.patch(p_fn text, p_from text[], p_to text[])
returns void
language plpgsql
as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
  i integer;
begin
  for i in 1 .. cardinality(p_from) loop
    if (length(def) - length(replace(def, p_from[i], ''))) / length(p_from[i]) <> 1 then
      raise exception '% is not the expected definition (anchor %)', p_fn, i;
    end if;
    def := replace(def, p_from[i], p_to[i]);
  end loop;
  execute def;
end;
$$;

-- 1. The restore compares with the time the end date was cleared.
select pg_temp.patch('public.answer_recurring_handover(text,uuid,text,uuid,uuid,boolean,date)',
  array[
    $a$        and (o.ends_on is not null or o.ends_on_set_at > held.set_at)$a$,
    $a$       pace_set, to_pace_prior, to_ends_on_prior, set_by, set_at)$a$,
    $a$      case when p_same then to_cleared end,
      auth.uid(), clock_timestamp())$a$,
    $a$      to_ends_on_prior = case when h.same and excluded.same then coalesce(h.to_ends_on_prior, excluded.to_ends_on_prior)
        else excluded.to_ends_on_prior end,$a$],
  array[
    $n$        and (o.ends_on is not null or o.ends_on_set_at > coalesce(held.to_ends_on_prior_at, held.set_at))$n$,
    $n$       pace_set, to_pace_prior, to_ends_on_prior, to_ends_on_prior_at, set_by, set_at)$n$,
    $n$      case when p_same then to_cleared end,
      case when p_same and to_cleared is not null then clock_timestamp() end,
      auth.uid(), clock_timestamp())$n$,
    $n$      to_ends_on_prior = case when h.same and excluded.same then coalesce(h.to_ends_on_prior, excluded.to_ends_on_prior)
        else excluded.to_ends_on_prior end,
      -- FLOW-872: and the time the first one cleared it.
      to_ends_on_prior_at = case when h.same and excluded.same and h.to_ends_on_prior is not null then h.to_ends_on_prior_at
        else excluded.to_ends_on_prior_at end,$n$]);

-- 2. set_payment_recurring says when it wrote.
select pg_temp.patch('public.set_payment_recurring(uuid,boolean,uuid)',
  array[$a$'prior_ends_on', cleared);$a$],
  array[$n$'prior_ends_on', cleared,
      'written_at', clock_timestamp());$n$]);

-- The app's ביטול of a switch, in one call.
create function public.undo_payment_recurring(
  p_id uuid,
  p_recurring boolean,
  p_ends_on date default null,
  p_written_at timestamptz default null,
  p_project_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
  today date := private.flow_today();
  party record;
  stream uuid;
  before_end date;
  restore boolean;
begin
  -- An owner or an editor writes (decision 0167); a viewer member or the demo viewer is refused.
  cid := private.current_company_id();
  if cid is null then
    if private.is_read_only() then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    raise exception 'no company';
  end if;
  if p_recurring is null or (p_ends_on is not null and p_written_at is null) then
    raise exception 'validation';
  end if;
  if not exists (
    select 1 from public.transactions t
    where t.id = p_id and t.company_id = cid and t.removed_at is null
  ) then
    raise exception 'transaction not found';
  end if;
  select * into party from private.payment_party(cid, p_id);
  if not found then
    raise exception 'no supplier or customer';
  end if;
  stream := private.line_charge_project(cid, p_id, p_project_id, today);
  -- Read before the switch goes back, since writing it can remove the row: the end date now, and whether the owner's
  -- word on it (an end date now, or one written or cleared after the undone write) keeps p_ends_on out.
  select o.ends_on into before_end
  from public.recurring_overrides o
  where o.company_id = cid and o.direction = party.direction and o.party_id = party.party_id
    and o.currency = party.currency and o.project_id is not distinct from stream;
  restore := p_ends_on is not null and not exists (
    select 1 from public.recurring_overrides o
    where o.company_id = cid and o.direction = party.direction and o.party_id = party.party_id
      and o.currency = party.currency and o.project_id is not distinct from stream
      and (o.ends_on is not null or o.ends_on_set_at > p_written_at)
  );
  perform private.write_recurring_override(cid, party.direction, party.party_id, party.currency, stream,
    'recurring', to_jsonb(p_recurring));
  -- Turning the switch on clears an end date that has passed; an undo keeps it.
  if before_end is not null and not exists (
    select 1 from public.recurring_overrides o
    where o.company_id = cid and o.direction = party.direction and o.party_id = party.party_id
      and o.currency = party.currency and o.project_id is not distinct from stream and o.ends_on = before_end
  ) then
    perform private.write_recurring_override(cid, party.direction, party.party_id, party.currency, stream,
      'ends_on', to_jsonb(before_end));
  end if;
  if restore then
    perform private.write_recurring_override(cid, party.direction, party.party_id, party.currency, stream,
      'ends_on', to_jsonb(p_ends_on));
  end if;
  return private.payment_recurring_state(cid, p_id, today, stream)
    || jsonb_build_object('override_project_id', stream, 'restored_ends_on', case when restore then p_ends_on end);
end;
$$;

revoke all on function public.undo_payment_recurring(uuid, boolean, date, timestamptz, uuid) from public, anon, authenticated, service_role;
grant execute on function public.undo_payment_recurring(uuid, boolean, date, timestamptz, uuid) to authenticated;

comment on function public.undo_payment_recurring(uuid, boolean, date, timestamptz, uuid) is
  'FLOW-872. The app''s undo of a recurring switch in one call: the switch goes back to p_recurring (an end date it would clear is kept), and p_ends_on, the end date the undone write (at p_written_at) cleared, goes back unless the owner''s word on the end date is newer.';

drop function pg_temp.patch(text, text[], text[]);

commit;
