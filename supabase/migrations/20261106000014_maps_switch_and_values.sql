-- Pilot feedback round 6:
--   1. Maps can be switched on or off, like the other features (off unless chosen).
--   2. Estimated values of in-kind gifts are private to staff and admins, and a function gives
--      them totals for reports. Volunteers can neither read nor enter a value.

-- ---------------------------------------------------------------------------
-- 1. The maps switch
-- ---------------------------------------------------------------------------

alter table public.org_settings drop constraint if exists org_settings_enabled_capabilities_check;
alter table public.org_settings add constraint org_settings_enabled_capabilities_check
  check (enabled_capabilities <@ array['stock', 'giveout', 'needs', 'drives', 'supporters', 'value', 'kits', 'maps']);

-- ---------------------------------------------------------------------------
-- 2. Values are for staff and admins only
-- Column privileges: every column of a line except the value ones stays readable by members.
-- ---------------------------------------------------------------------------

do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'transaction_lines' and column_name not like 'value\_%';
  execute 'revoke select on public.transaction_lines from authenticated';
  execute format('grant select (%s) on public.transaction_lines to authenticated', cols);
end $$;

-- Nobody without a staff or admin role can record a value. (Direct database access by the
-- system, which has no signed-in user, is left alone so imports and tests still work.)
create or replace function app.check_value_role()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null
     and (new.value_status is not null or new.value_amount is not null or new.value_method is not null)
     and not app.has_role(new.organization_id, array['admin', 'staff']) then
    raise exception 'Only staff can record estimated values' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger transaction_lines_value_role
  before insert on public.transaction_lines
  for each row execute function app.check_value_role();

-- Totals of estimated value received in a period, by currency, for staff and admins.
create or replace function public.value_summary(org uuid, since timestamptz default null, until timestamptz default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare result jsonb;
begin
  if not app.has_role(org, array['admin', 'staff']) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('currency', cur, 'total', total, 'lines', n)), '[]'::jsonb) into result
  from (
    select coalesce(l.value_currency, 'CAD') as cur, sum(l.value_amount) as total, count(*) as n
    from public.transaction_lines l
    join public.transactions t on t.id = l.transaction_id
    where l.organization_id = org and t.kind = 'receive' and l.value_amount is not null
      and (since is null or t.created_at >= since)
      and (until is null or t.created_at <= until)
      and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
    group by coalesce(l.value_currency, 'CAD')
  ) x;
  return result;
end;
$$;

revoke all on function public.value_summary(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.value_summary(uuid, timestamptz, timestamptz) to authenticated;
