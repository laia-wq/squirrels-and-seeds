-- Most organizations will mostly receive and give out, and only sometimes count the shelf.
-- A number that comes from the records (what was received and given out) is therefore
-- normal and trusted. A count is an extra check, not a requirement.
--
-- An item is only flagged "check" when something looks wrong: a balance below zero, a
-- give-out that went past what was recorded, or a level that has gone stale. An old count
-- on its own no longer raises a flag, and "running low" works from the recorded number.

drop view if exists public.item_state;

create view public.item_state with (security_invoker = true) as
with it as (
  select i.id as item_id, i.organization_id, i.category_id, i.name, i.unit, i.minimum, i.target,
         coalesce(i.mode_override, c.default_mode) as mode,
         coalesce(c.recheck_days, os.recheck_days_default) as recheck_days
  from public.items i
  join public.categories c on c.id = i.category_id
  join public.org_settings os on os.organization_id = i.organization_id
  where i.archived_at is null
),
pos as (
  select item_id,
         sum(balance) as total,
         count(*) filter (where not (balance = 0 and counted_at is null)) as relevant,
         bool_or(status = 'recount_needed' or balance < 0) as flagged
  from public.stock_positions
  group by item_id
),
lv as (
  select distinct on (o.item_id, o.location_id)
         o.item_id, o.location_id, o.level, o.observed_at
  from public.observations o
  where o.kind = 'level' and o.item_id is not null
  order by o.item_id, o.location_id, o.observed_at desc
),
lvs as (
  select lv.item_id,
         count(*) as obs_count,
         count(*) filter (
           where lv.level in ('out', 'low') and now() - lv.observed_at <= make_interval(days => it.recheck_days)
         ) as short_count,
         count(*) filter (
           where lv.level = 'unknown' or now() - lv.observed_at > make_interval(days => it.recheck_days)
         ) as unsure_count,
         max(lv.observed_at) as last_observed_at,
         min(case lv.level when 'out' then 0 when 'low' then 1 when 'okay' then 2 when 'plenty' then 3 end)
           filter (where lv.level <> 'unknown' and now() - lv.observed_at <= make_interval(days => it.recheck_days))
           as lowest_fresh_rank
  from lv join it on it.item_id = lv.item_id
  group by lv.item_id
),
signals as (
  select it.*, p.total, lvs.last_observed_at, lvs.lowest_fresh_rank,
    case when it.mode = 'exact' then
      case
        when coalesce(p.relevant, 0) = 0 then 'unknown'
        when p.flagged then 'check'
        when it.minimum is not null and p.total <= it.minimum then 'short'
        else 'ok'
      end
    end as count_state,
    case when lvs.obs_count is not null then
      case
        when lvs.short_count > 0 then 'short'
        when lvs.unsure_count > 0 then 'check'
        else 'ok'
      end
    end as level_state
  from it
  left join pos p on p.item_id = it.item_id
  left join lvs on lvs.item_id = it.item_id
)
select
  s.organization_id,
  s.item_id,
  s.category_id,
  s.name,
  s.unit,
  s.mode,
  s.minimum,
  s.target,
  s.recheck_days,
  case when s.mode = 'exact' then s.total end as exact_total,
  (array['out', 'low', 'okay', 'plenty'])[s.lowest_fresh_rank + 1] as lowest_level,
  s.last_observed_at,
  case
    when s.count_state is null and s.level_state is null then
      case when s.mode = 'approximate' then 'unknown' else 'untracked' end
    when s.count_state = 'short' or s.level_state = 'short' then 'short'
    when s.count_state = 'check' or s.level_state = 'check' then 'check'
    when s.count_state = 'ok' or s.level_state = 'ok' then 'ok'
    else 'unknown'
  end as state,
  case
    when s.mode = 'exact' and s.total is not null and coalesce(s.target, s.minimum) is not null
      then greatest(coalesce(s.target, s.minimum) - s.total, 0)
  end as shortfall
from signals s;

revoke all on public.item_state from anon, authenticated;
grant select on public.item_state to authenticated;
