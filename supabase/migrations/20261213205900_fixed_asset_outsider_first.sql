-- FLOW-1396 follow-up. mcp_get_fixed_asset(id, rows) checked its new rows argument before it looked up the asset,
-- so a member of another company calling it with an unknown rows value got 'validation' instead of the null
-- answer every other read gives for an asset that is not the caller's (cross_company_sweep tests 13 and 14).
-- The asset is now looked up first; a valid call answers exactly as before.
begin;

create or replace function public.mcp_get_fixed_asset(p_asset_id uuid, p_rows text default 'all')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cid uuid := private.readable_company_id();
  show_rows text := coalesce(p_rows, 'all');
  shown jsonb;
begin
  if cid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.fixed_assets x where x.company_id = cid and x.id = p_asset_id) then
    return null;
  end if;
  if show_rows not in ('all', 'planned', 'none') then
    raise exception 'validation';
  end if;
  shown := private.fa_json(cid, p_asset_id, show_rows <> 'none');
  if show_rows = 'planned' then
    shown := shown || jsonb_build_object('rows', coalesce((
      select jsonb_agg(e.v order by e.i)
      from jsonb_array_elements(shown -> 'rows') with ordinality e(v, i)
      where e.v ->> 'state' = 'planned'), '[]'::jsonb));
  end if;
  return shown || jsonb_build_object('disposal', private.fa_disposal(cid, p_asset_id));
end;
$$;
revoke all on function public.mcp_get_fixed_asset(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mcp_get_fixed_asset(uuid, text) to authenticated;

commit;
