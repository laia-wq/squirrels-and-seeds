-- Estimated worth, split by supporter, by drive and by category, so those screens and the History report can show it.
-- Values are private to staff and admins (the value columns cannot be read directly), so this is a function that checks the role.
-- since / until: the period (both optional). scope: 'all' (the default), 'none' (no program) or a program id, like value_summary.
-- Donations that were undone are left out.

create or replace function public.value_breakdown(org uuid, since timestamptz default null, until timestamptz default null, scope text default 'all')
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  result jsonb;
  prog uuid;
begin
  if not app.has_role(org, array['admin', 'staff']) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if scope is not null and scope not in ('all', 'none') then
    prog := scope::uuid;
  end if;

  with v as (
    select t.party_id, t.drive_id, coalesce(i.category_id, l.category_id) as category_id,
           coalesce(l.value_currency, 'CAD') as cur, l.value_amount as amt
    from public.transaction_lines l
    join public.transactions t on t.id = l.transaction_id
    left join public.items i on i.id = l.item_id
    where l.organization_id = org and t.kind = 'receive' and l.value_amount is not null
      and (since is null or t.created_at >= since)
      and (until is null or t.created_at <= until)
      and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
      and (
        scope is null or scope = 'all'
        or (scope = 'none' and i.program_id is null)
        or (prog is not null and i.program_id = prog)
      )
  )
  select jsonb_build_object(
    'by_party', coalesce((select jsonb_agg(jsonb_build_object('id', party_id, 'currency', cur, 'total', s))
                          from (select party_id, cur, sum(amt) as s from v where party_id is not null group by party_id, cur) x), '[]'::jsonb),
    'by_drive', coalesce((select jsonb_agg(jsonb_build_object('id', drive_id, 'currency', cur, 'total', s))
                          from (select drive_id, cur, sum(amt) as s from v where drive_id is not null group by drive_id, cur) x), '[]'::jsonb),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('id', category_id, 'currency', cur, 'total', s))
                             from (select category_id, cur, sum(amt) as s from v where category_id is not null group by category_id, cur) x), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.value_breakdown(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.value_breakdown(uuid, timestamptz, timestamptz, text) to authenticated;
