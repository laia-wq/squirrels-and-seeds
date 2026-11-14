-- Keeps the app fast as organizations accumulate history.
--  1. Indexes the multi-organization queries were missing. Without them every page load scanned every
--     organization's rows before the row-level rules threw most of them away.
--  2. position_balances: the running balance per item and place, kept up to date by a trigger when a
--     movement is recorded, so stock_positions no longer re-adds the whole ledger on every page load.
--  3. trend_data: the History charts are added up in the database and only the totals travel to the browser.

-- ---------------------------------------------------------------------------
-- 1. Indexes
-- ---------------------------------------------------------------------------
create index if not exists movements_org_time_idx on public.movements (organization_id, created_at);
create index if not exists transaction_lines_org_item_idx on public.transaction_lines (organization_id, item_id);
create index if not exists transactions_org_created_idx on public.transactions (organization_id, created_at desc);
create index if not exists transactions_org_count_idx on public.transactions (organization_id, created_at desc) where kind = 'count';
create index if not exists transaction_lines_override_idx on public.transaction_lines (item_id, from_location_id) where override_reason is not null;

-- ---------------------------------------------------------------------------
-- 2. Running balances
-- ---------------------------------------------------------------------------
create table if not exists public.position_balances (
  item_id          uuid not null references public.items (id),
  location_id      uuid not null references public.locations (id),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  balance          numeric not null default 0,
  movement_count   bigint not null default 0,
  last_movement_at timestamptz,
  primary key (item_id, location_id)
);
create index if not exists position_balances_org_idx on public.position_balances (organization_id);

alter table public.position_balances enable row level security;
drop policy if exists position_balances_select on public.position_balances;
create policy position_balances_select on public.position_balances for select to authenticated
  using (app.is_member(organization_id) and app.can_see_location(location_id));
revoke all on public.position_balances from anon, authenticated;
grant select on public.position_balances to authenticated;

insert into public.position_balances (item_id, location_id, organization_id, balance, movement_count, last_movement_at)
select item_id, location_id, organization_id, sum(quantity_delta), count(*), max(created_at)
from public.movements
group by item_id, location_id, organization_id
on conflict (item_id, location_id) do update
  set balance = excluded.balance, movement_count = excluded.movement_count, last_movement_at = excluded.last_movement_at;

create or replace function app.bump_position()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.position_balances (item_id, location_id, organization_id, balance, movement_count, last_movement_at)
  values (new.item_id, new.location_id, new.organization_id, new.quantity_delta, 1, new.created_at)
  on conflict (item_id, location_id) do update
    set balance = public.position_balances.balance + excluded.balance,
        movement_count = public.position_balances.movement_count + 1,
        last_movement_at = greatest(public.position_balances.last_movement_at, excluded.last_movement_at);
  return new;
end;
$$;

drop trigger if exists movements_bump_position on public.movements;
create trigger movements_bump_position
  after insert on public.movements
  for each row execute function app.bump_position();

-- Same columns as before; the balance now comes from the running total instead of adding up the ledger.
create or replace view public.stock_positions with (security_invoker = true) as
with keys as (
  select item_id, location_id from public.position_balances
  union
  select l.item_id, l.to_location_id
  from public.transactions t
  cross join lateral (
    select item_id, to_location_id from public.transaction_lines
    where transaction_id = t.id and item_id is not null
  ) l
  where t.kind = 'count'
),
sums as (
  select item_id, location_id, balance, movement_count, last_movement_at
  from public.position_balances
),
last_counts as (
  select distinct on (l.item_id, l.to_location_id)
         l.item_id, l.to_location_id as location_id,
         l.quantity as counted_quantity, t.created_at as counted_at, t.created_by as counted_by
  from public.transactions t
  cross join lateral (
    select item_id, to_location_id, quantity from public.transaction_lines
    where transaction_id = t.id and item_id is not null
  ) l
  where t.kind = 'count'
    and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
  order by l.item_id, l.to_location_id, t.created_at desc
)
select
  i.organization_id,
  k.item_id,
  k.location_id,
  i.unit,
  coalesce(s.balance, 0) as balance,
  coalesce(s.movement_count, 0) as movement_count,
  s.last_movement_at,
  c.counted_at,
  c.counted_quantity,
  c.counted_by,
  coalesce(cat.recheck_days, os.recheck_days_default) as recheck_days,
  case
    when c.counted_at is null then 'not_verified'
    when coalesce(s.balance, 0) < 0 or exists (
      select 1
      from public.transaction_lines ol join public.transactions ot on ot.id = ol.transaction_id
      where ol.item_id = k.item_id and ol.from_location_id = k.location_id
        and ol.override_reason is not null and ot.created_at > c.counted_at
        and not exists (select 1 from public.transactions r where r.reverses_id = ot.id)
    ) then 'recount_needed'
    when now() - c.counted_at > make_interval(days => coalesce(cat.recheck_days, os.recheck_days_default)) then 'stale'
    else 'fresh'
  end as status
from keys k
join public.items i on i.id = k.item_id
join public.categories cat on cat.id = i.category_id
join public.org_settings os on os.organization_id = i.organization_id
left join sums s on s.item_id = k.item_id and s.location_id = k.location_id
left join last_counts c on c.item_id = k.item_id and c.location_id = k.location_id;

-- ---------------------------------------------------------------------------
-- 3. Chart totals, added up in the database
-- Checks membership itself and works out which places the caller may see once, instead of checking every row.
-- Dates are bucketed in the caller's own time zone so a week starts on their Monday.
-- ---------------------------------------------------------------------------
create or replace function public.trend_data(org uuid, since timestamptz default null, tz text default 'UTC')
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  vis uuid[];
  first_at timestamptz;
  lo timestamptz;
  b text;
  flow jsonb;
  mv jsonb;
  before_rows jsonb;
  days jsonb;
  givers jsonb;
  worth jsonb := '[]'::jsonb;
begin
  if not app.is_member(org) then
    raise exception 'Not a member of this organization' using errcode = '42501';
  end if;
  select coalesce(array_agg(id), '{}') into vis from public.locations where organization_id = org and app.can_see_location(id);
  select least(
    (select min(created_at) from public.transactions where organization_id = org),
    (select min(created_at) from public.movements where organization_id = org and location_id = any (vis))
  ) into first_at;
  if first_at is null then
    return jsonb_build_object('bucket', 'week', 'first', null, 'flow', '[]'::jsonb, 'moves', '[]'::jsonb, 'before', '[]'::jsonb, 'days', '[]'::jsonb, 'givers', '[]'::jsonb, 'worth', '[]'::jsonb);
  end if;
  lo := greatest(coalesce(since, first_at), first_at);
  b := case when now() - lo <= interval '182 days' then 'week' else 'month' end;

  select coalesce(jsonb_agg(jsonb_build_object('d', d, 'item_id', item_id, 'kind', kind, 'unit', unit, 'q', q)), '[]'::jsonb)
  into flow
  from (
    select to_char(date_trunc(b, t.created_at at time zone tz), 'YYYY-MM-DD') as d,
           l.item_id, t.kind, l.unit, sum(l.quantity) as q
    from public.transaction_lines l join public.transactions t on t.id = l.transaction_id
    where t.organization_id = org and t.kind in ('receive', 'give') and t.reverses_id is null
      and l.item_id is not null and l.quantity is not null
      and (l.from_location_id is null or l.from_location_id = any (vis))
      and (l.to_location_id is null or l.to_location_id = any (vis))
      and (since is null or t.created_at >= since)
      and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
    group by 1, 2, 3, 4
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('d', d, 'item_id', item_id, 'unit', unit, 'q', q)), '[]'::jsonb)
  into mv
  from (
    select to_char(date_trunc(b, m.created_at at time zone tz), 'YYYY-MM-DD') as d, m.item_id, m.unit, sum(m.quantity_delta) as q
    from public.movements m
    where m.organization_id = org and m.location_id = any (vis) and (since is null or m.created_at >= since)
    group by 1, 2, 3
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'unit', unit, 'q', q)), '[]'::jsonb)
  into before_rows
  from (
    select m.item_id, m.unit, sum(m.quantity_delta) as q
    from public.movements m
    where m.organization_id = org and m.location_id = any (vis) and since is not null and m.created_at < since
    group by 1, 2
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('wd', wd, 'kind', kind, 'n', n)), '[]'::jsonb)
  into days
  from (
    select extract(isodow from t.created_at at time zone tz)::int as wd, t.kind, count(*) as n
    from public.transactions t
    where t.organization_id = org and t.kind in ('receive', 'give') and t.reverses_id is null
      and (since is null or t.created_at >= since)
      and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
    group by 1, 2
  ) x;

  -- Donors with the most gifts in the period (names are looked up by the app, for staff only)
  -- Gifts per donor: overall (cat is null) and per category, so the picture can follow the category chosen
  select coalesce(jsonb_agg(jsonb_build_object('party_id', party_id, 'cat', cat, 'n', n)), '[]'::jsonb)
  into givers
  from (
    select g.party_id, null::uuid as cat, count(*) as n
    from public.transactions g
    where g.organization_id = org and g.kind = 'receive' and g.reverses_id is null and g.party_id is not null
      and (since is null or g.created_at >= since)
      and not exists (select 1 from public.transactions r where r.reverses_id = g.id)
    group by 1
    union all
    select t.party_id, coalesce(l.category_id, i.category_id) as cat, count(distinct t.id) as n
    from public.transactions t
    join public.transaction_lines l on l.transaction_id = t.id
    left join public.items i on i.id = l.item_id
    where t.organization_id = org and t.kind = 'receive' and t.reverses_id is null and t.party_id is not null
      and (since is null or t.created_at >= since)
      and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
    group by 1, 2
  ) x;

  -- Estimated worth of donations, month by month and category. Staff and admins only, like everywhere else.
  if app.has_role(org, array['admin', 'staff']) then
    select coalesce(jsonb_agg(jsonb_build_object('d', d, 'cat', cat, 'item_id', item_id, 'cur', cur, 'amt', amt, 'n', n, 'valued', v)), '[]'::jsonb)
    into worth
    from (
      select to_char(date_trunc('month', t.created_at at time zone tz), 'YYYY-MM-DD') as d,
             coalesce(l.category_id, i.category_id) as cat,
             l.item_id,
             coalesce(l.value_currency, 'CAD') as cur,
             coalesce(sum(l.value_amount), 0) as amt,
             count(*) as n,
             count(l.value_amount) as v
      from public.transaction_lines l
      join public.transactions t on t.id = l.transaction_id
      left join public.items i on i.id = l.item_id
      where t.organization_id = org and t.kind = 'receive' and t.reverses_id is null
        and (l.from_location_id is null or l.from_location_id = any (vis))
        and (l.to_location_id is null or l.to_location_id = any (vis))
        and (since is null or t.created_at >= since)
        and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
      group by 1, 2, 3, 4
    ) x;
  end if;

  return jsonb_build_object(
    'bucket', b,
    'first', to_char(lo at time zone tz, 'YYYY-MM-DD'),
    'flow', flow, 'moves', mv, 'before', before_rows, 'days', days, 'givers', givers, 'worth', worth);
end;
$$;

revoke all on function public.trend_data(uuid, timestamptz, text) from public, anon;
grant execute on function public.trend_data(uuid, timestamptz, text) to authenticated;
