-- Pilot feedback round 3:
--   1. A receipt or give-out with no number is no longer silently ignored: the item is flagged
--      "amount unknown" until the next count settles it.
--   2. Items counted by weight can say how much one piece weighs, so give-outs can be entered
--      in pieces.
--   3. Anyone on the team can send feedback; admins read it.

-- ---------------------------------------------------------------------------
-- 2. Piece weight
-- ---------------------------------------------------------------------------

alter table public.items add column piece_weight numeric check (piece_weight is null or piece_weight > 0);

-- ---------------------------------------------------------------------------
-- 3. Feedback
-- ---------------------------------------------------------------------------

create table public.feedback (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null default auth.uid(),
  role            text,
  kind            text not null default 'idea' check (kind in ('idea', 'problem', 'question', 'praise')),
  message         text not null check (char_length(btrim(message)) between 1 and 4000),
  page            text,
  status          text not null default 'new' check (status in ('new', 'read', 'done')),
  created_at      timestamptz not null default now()
);
create index feedback_org_idx on public.feedback (organization_id, created_at desc);

alter table public.feedback enable row level security;

create policy feedback_insert on public.feedback for insert to authenticated
  with check (app.is_member(organization_id) and user_id = auth.uid());
create policy feedback_select on public.feedback for select to authenticated
  using (app.has_role(organization_id, array['admin']) or user_id = auth.uid());
create policy feedback_update on public.feedback for update to authenticated
  using (app.has_role(organization_id, array['admin']))
  with check (app.has_role(organization_id, array['admin']));

revoke all on public.feedback from anon, authenticated;
grant select, insert, update on public.feedback to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Amount unknown
-- An item that was received or given out without a number is flagged until a count
-- is taken after that entry (or the entry is undone).
-- ---------------------------------------------------------------------------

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
         bool_or(status = 'recount_needed' or balance < 0) as flagged,
         max(counted_at) as last_count_at
  from public.stock_positions
  group by item_id
),
unk as (
  select tl.item_id, max(t.created_at) as last_unknown_at
  from public.transaction_lines tl
  join public.transactions t on t.id = tl.transaction_id
  where tl.item_id is not null and tl.quantity is null and t.kind in ('receive', 'give')
    and not exists (select 1 from public.transactions r where r.reverses_id = t.id)
  group by tl.item_id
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
    (u.last_unknown_at is not null and u.last_unknown_at > coalesce(p.last_count_at, '-infinity'::timestamptz)) as unknown_amount,
    case when it.mode = 'exact' then
      case
        when (u.last_unknown_at is not null and u.last_unknown_at > coalesce(p.last_count_at, '-infinity'::timestamptz)) then 'check'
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
  left join unk u on u.item_id = it.item_id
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
  end as shortfall,
  s.unknown_amount
from signals s;

revoke all on public.item_state from anon, authenticated;
grant select on public.item_state to authenticated;
