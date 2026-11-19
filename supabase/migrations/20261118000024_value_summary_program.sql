-- The estimated-worth total on the History screen can follow the chosen program.
-- scope: 'all' (everything, the default), 'none' (what belongs to no program), or a program id.
-- The old three-argument form is replaced; calls that leave scope out still work and mean "all".

drop function if exists public.value_summary(uuid, timestamptz, timestamptz);

create or replace function public.value_summary(org uuid, since timestamptz default null, until timestamptz default null, scope text default 'all')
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
  select coalesce(jsonb_agg(jsonb_build_object('currency', cur, 'total', total, 'lines', n)), '[]'::jsonb) into result
  from (
    select coalesce(l.value_currency, 'CAD') as cur, sum(l.value_amount) as total, count(*) as n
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
    group by coalesce(l.value_currency, 'CAD')
  ) x;
  return result;
end;
$$;

revoke all on function public.value_summary(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.value_summary(uuid, timestamptz, timestamptz, text) to authenticated;
