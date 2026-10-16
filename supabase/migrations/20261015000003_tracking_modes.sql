-- Squirrels & Seeds: Phase 2
-- Approximate (level) and location-only tracking, needs, derived item state,
-- organization setup, and CSV import.
--
-- Rules carried through from the architecture:
--   * A level is never converted to a number, and a number is never inferred from a level.
--   * Unknown is not zero, and stale is not "fine".
--   * A needs list can exist with no stock records at all.

-- ---------------------------------------------------------------------------
-- Observations: request ids make repeated submissions harmless
-- ---------------------------------------------------------------------------

alter table public.observations add column client_request_id uuid;
create unique index observations_request_idx
  on public.observations (organization_id, client_request_id, item_id, location_id, kind)
  where client_request_id is not null;

create or replace function public.post_observation(org uuid, request_id uuid, observations jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o jsonb;
  it public.items%rowtype;
  mode text;
  k text;
  lvl text;
  loc uuid;
  note_text text;
  recorded int := 0;
  n int;
begin
  perform app.require_member(org);
  if jsonb_typeof(observations) is distinct from 'array' or jsonb_array_length(observations) = 0 then
    raise exception 'Add at least one observation' using errcode = '23514';
  end if;

  for o in select * from jsonb_array_elements(observations) loop
    select * into it from public.items
    where id = nullif(o ->> 'item_id', '')::uuid and organization_id = org and archived_at is null;
    if not found then
      raise exception 'Unknown item' using errcode = '23514';
    end if;
    mode := app.item_mode(it.id);
    k := o ->> 'kind';
    loc := nullif(o ->> 'location_id', '')::uuid;
    perform app.check_stock_location(org, loc, false);
    lvl := null;
    note_text := null;

    if k = 'level' then
      if mode <> 'approximate' then
        raise exception '% is not tracked by level', it.name using errcode = '23514';
      end if;
      lvl := o ->> 'level';
      if lvl is null or lvl not in ('unknown', 'out', 'low', 'okay', 'plenty') then
        raise exception 'Choose Unknown, Out, Low, Okay or Plenty for %', it.name using errcode = '23514';
      end if;
    elsif k = 'where' then
      if mode not in ('location_only', 'approximate') then
        raise exception '% does not use location notes', it.name using errcode = '23514';
      end if;
      note_text := nullif(trim(o ->> 'note'), '');
      if note_text is null then
        raise exception 'Say where % can be found', it.name using errcode = '23514';
      end if;
    else
      raise exception 'Unknown observation kind' using errcode = '23514';
    end if;

    -- clock_timestamp(), not now(): two observations in one transaction must still order correctly
    insert into public.observations
      (organization_id, item_id, location_id, kind, level, note, observed_at, observed_by, source, client_request_id)
    values (org, it.id, loc, k, lvl, note_text, clock_timestamp(), auth.uid(), nullif(o ->> 'source', ''), request_id)
    on conflict do nothing;
    get diagnostics n = row_count;
    recorded := recorded + n;
  end loop;

  return jsonb_build_object('recorded', recorded, 'duplicate', recorded = 0);
end;
$$;

-- ---------------------------------------------------------------------------
-- Needs: plans that stand on their own, with or without stock records
-- ---------------------------------------------------------------------------

create table public.needs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  item_id          uuid references public.items (id),
  category_id      uuid references public.categories (id),
  location_id      uuid references public.locations (id),
  title            text,
  urgency          text not null default 'normal' check (urgency in ('low', 'normal', 'urgent')),
  quantity         numeric check (quantity is null or quantity > 0),
  unit             text,
  origin           text not null default 'manual' check (origin in ('manual', 'suggested')),
  shareable        boolean not null default false,
  status           text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  note             text,
  created_at       timestamptz not null default now(),
  created_by       uuid references auth.users (id),
  resolved_at      timestamptz,
  check (item_id is not null or category_id is not null or length(trim(coalesce(title, ''))) > 0),
  check (quantity is null or unit is not null)
);
create index needs_org_idx on public.needs (organization_id, status);

alter table public.needs enable row level security;

-- Members read needs; a need at a restricted location is hidden from those without access.
create policy needs_select on public.needs for select to authenticated
  using (app.is_member(organization_id) and (location_id is null or app.can_see_location(location_id)));
create policy needs_insert on public.needs for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy needs_update on public.needs for update to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy needs_delete on public.needs for delete to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']));

create trigger audit_needs after insert or update or delete on public.needs
  for each row execute function app.audit_change();

revoke all on public.needs from anon, authenticated;
grant select, insert, update, delete on public.needs to authenticated;

-- ---------------------------------------------------------------------------
-- item_state: one row per item saying how far its stock can be trusted.
--   short      a fresh count is at or under the minimum, or a fresh level is Low/Out
--   check      the numbers or levels are stale, unknown or flagged: look at the shelf
--   ok         fresh and above the minimum (or level Okay/Plenty)
--   unknown    nothing recorded yet
--   untracked  location-only and not-tracked items never claim a quantity
-- Exact totals and levels are reported separately and never combined.
-- ---------------------------------------------------------------------------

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
         bool_and(status = 'fresh' or (balance = 0 and counted_at is null)) as all_fresh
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
)
select
  it.organization_id,
  it.item_id,
  it.category_id,
  it.name,
  it.unit,
  it.mode,
  it.minimum,
  it.target,
  it.recheck_days,
  case when it.mode = 'exact' then p.total end as exact_total,
  case when it.mode = 'approximate' then (array['out', 'low', 'okay', 'plenty'])[lvs.lowest_fresh_rank + 1] end as lowest_level,
  case when it.mode = 'approximate' then lvs.last_observed_at end as last_observed_at,
  case it.mode
    when 'exact' then case
      when coalesce(p.relevant, 0) = 0 then 'unknown'
      when not p.all_fresh then 'check'
      when it.minimum is not null and p.total <= it.minimum then 'short'
      else 'ok'
    end
    when 'approximate' then case
      when lvs.obs_count is null then 'unknown'
      when lvs.short_count > 0 then 'short'
      when lvs.unsure_count > 0 then 'check'
      else 'ok'
    end
    else 'untracked'
  end as state,
  case
    when it.mode = 'exact' and p.total is not null and coalesce(it.target, it.minimum) is not null
      then greatest(coalesce(it.target, it.minimum) - p.total, 0)
  end as shortfall
from it
left join pos p on p.item_id = it.item_id
left join lvs on lvs.item_id = it.item_id;

revoke all on public.item_state from anon, authenticated;
grant select on public.item_state to authenticated;

-- Latest location note per item and place, for the "Where is it?" search.
create view public.location_notes with (security_invoker = true) as
select distinct on (o.item_id, o.location_id)
       o.organization_id, o.item_id, o.location_id, o.note, o.observed_at, o.observed_by
from public.observations o
where o.kind = 'where' and o.item_id is not null
order by o.item_id, o.location_id, o.observed_at desc;

revoke all on public.location_notes from anon, authenticated;
grant select on public.location_notes to authenticated;

-- Latest level per item and place, with its age.
create view public.item_levels with (security_invoker = true) as
select distinct on (o.item_id, o.location_id)
       o.organization_id, o.item_id, o.location_id, o.level, o.observed_at, o.observed_by, o.source
from public.observations o
where o.kind = 'level' and o.item_id is not null
order by o.item_id, o.location_id, o.observed_at desc;

revoke all on public.item_levels from anon, authenticated;
grant select on public.item_levels to authenticated;

-- ---------------------------------------------------------------------------
-- Organization setup (settings, starter categories, first place), admin only
-- settings: { capabilities?, give_out_label?, recipient_noun?, recheck_days_default?,
--             checkout_policy?, home_cards? }
-- categories: [{ name, default_mode, default_unit?, recheck_days?, attribute_names? }]
-- ---------------------------------------------------------------------------

create or replace function public.apply_setup(
  org uuid, settings jsonb default '{}'::jsonb, categories jsonb default '[]'::jsonb, first_location text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  c jsonb;
  added int := 0;
  n int;
begin
  perform app.require_member(org, array['admin']);

  update public.org_settings s set
    enabled_capabilities = case when settings ? 'capabilities'
      then array(select jsonb_array_elements_text(settings -> 'capabilities')) else s.enabled_capabilities end,
    home_cards = case when settings ? 'home_cards'
      then array(select jsonb_array_elements_text(settings -> 'home_cards')) else s.home_cards end,
    give_out_label = coalesce(nullif(trim(settings ->> 'give_out_label'), ''), s.give_out_label),
    recipient_noun = case when settings ? 'recipient_noun' then trim(settings ->> 'recipient_noun') else s.recipient_noun end,
    recheck_days_default = coalesce((settings ->> 'recheck_days_default')::int, s.recheck_days_default),
    checkout_policy = coalesce(settings ->> 'checkout_policy', s.checkout_policy),
    updated_at = now(),
    updated_by = auth.uid()
  where s.organization_id = org;

  for c in select * from jsonb_array_elements(coalesce(categories, '[]'::jsonb)) loop
    insert into public.categories (organization_id, name, default_mode, default_unit, recheck_days, attribute_names)
    values (
      org,
      trim(c ->> 'name'),
      coalesce(c ->> 'default_mode', 'exact'),
      nullif(trim(c ->> 'default_unit'), ''),
      nullif(c ->> 'recheck_days', '')::int,
      coalesce(array(select jsonb_array_elements_text(c -> 'attribute_names')), '{}'))
    on conflict (organization_id, name) do nothing;
    get diagnostics n = row_count;
    added := added + n;
  end loop;

  if nullif(trim(first_location), '') is not null
     and not exists (select 1 from public.locations where organization_id = org and archived_at is null) then
    insert into public.locations (organization_id, name) values (org, trim(first_location));
  end if;

  return jsonb_build_object('categories_added', added);
end;
$$;

-- ---------------------------------------------------------------------------
-- CSV import of items and opening counts.
-- rows: [{ category, name, variant?, unit, minimum?, location?, quantity? }]
-- All rows are validated first. If any is wrong nothing is written and every
-- problem is reported with its spreadsheet row number (the header is row 1).
-- ---------------------------------------------------------------------------

create or replace function public.import_items(org uuid, rows jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r jsonb;
  idx int := 0;
  errors jsonb := '[]'::jsonb;
  cat_name text;
  item_name text;
  variant text;
  unit_text text;
  loc_name text;
  qty_text text;
  min_text text;
  cat public.categories%rowtype;
  existing public.items%rowtype;
  loc public.locations%rowtype;
  seen text[] := '{}';
  seen_key text;
  cats_created int := 0;
  items_created int := 0;
  items_existing int := 0;
  counted int := 0;
  cat_id uuid;
  item_id uuid;
  grp record;
  count_lines jsonb;
  n int;
begin
  perform app.require_member(org, array['admin', 'staff']);
  if jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows) = 0 then
    return jsonb_build_object('ok', false, 'errors',
      jsonb_build_array(jsonb_build_object('row', 1, 'message', 'The file has no rows to import')));
  end if;
  if jsonb_array_length(rows) > 2000 then
    return jsonb_build_object('ok', false, 'errors',
      jsonb_build_array(jsonb_build_object('row', 1, 'message', 'Import at most 2000 rows at a time')));
  end if;

  -- Pass 1: validate everything, write nothing.
  for r in select * from jsonb_array_elements(rows) loop
    idx := idx + 1;
    cat_name := nullif(trim(r ->> 'category'), '');
    item_name := nullif(trim(r ->> 'name'), '');
    variant := nullif(trim(r ->> 'variant'), '');
    unit_text := nullif(trim(r ->> 'unit'), '');
    loc_name := nullif(trim(r ->> 'location'), '');
    qty_text := nullif(trim(r ->> 'quantity'), '');
    min_text := nullif(trim(r ->> 'minimum'), '');

    if cat_name is null then
      errors := errors || jsonb_build_object('row', idx + 1, 'message', 'Category is missing');
    end if;
    if item_name is null then
      errors := errors || jsonb_build_object('row', idx + 1, 'message', 'Name is missing');
    end if;
    if qty_text is not null and qty_text !~ '^[0-9]+([.,][0-9]+)?$' then
      errors := errors || jsonb_build_object('row', idx + 1, 'message', 'Quantity must be a number (zero is allowed)');
    end if;
    if min_text is not null and min_text !~ '^[0-9]+([.,][0-9]+)?$' then
      errors := errors || jsonb_build_object('row', idx + 1, 'message', 'Minimum must be a number');
    end if;

    if cat_name is not null and item_name is not null then
      select * into cat from public.categories
      where organization_id = org and lower(name) = lower(cat_name) and archived_at is null;
      if found then
        select * into existing from public.items
        where organization_id = org and category_id = cat.id and lower(name) = lower(item_name)
          and coalesce(attributes ->> 'variant', '') = coalesce(variant, '') and archived_at is null;
        if found then
          if unit_text is not null and unit_text <> existing.unit then
            errors := errors || jsonb_build_object('row', idx + 1,
              'message', format('%s is already counted in %s, not %s', item_name, existing.unit, unit_text));
          end if;
        elsif unit_text is null then
          errors := errors || jsonb_build_object('row', idx + 1, 'message', 'Unit is missing');
        end if;
        if qty_text is not null and cat.default_mode <> 'exact' then
          errors := errors || jsonb_build_object('row', idx + 1,
            'message', 'Opening counts only apply to categories that are counted exactly');
        end if;
      elsif unit_text is null then
        errors := errors || jsonb_build_object('row', idx + 1, 'message', 'Unit is missing');
      end if;

      if qty_text is not null then
        if loc_name is null then
          errors := errors || jsonb_build_object('row', idx + 1, 'message', 'A quantity needs a location');
        else
          select * into loc from public.locations
          where organization_id = org and lower(name) = lower(loc_name) and archived_at is null;
          if not found or not loc.holds_stock or not app.can_see_location(loc.id) then
            errors := errors || jsonb_build_object('row', idx + 1,
              'message', format('Location "%s" was not found; add it first', loc_name));
          end if;
        end if;
        seen_key := lower(coalesce(cat_name, '')) || '|' || lower(coalesce(item_name, '')) || '|' ||
                    lower(coalesce(variant, '')) || '|' || lower(coalesce(loc_name, ''));
        if seen_key = any (seen) then
          errors := errors || jsonb_build_object('row', idx + 1, 'message', 'This item and location appear twice');
        end if;
        seen := seen || seen_key;
      end if;
    end if;
  end loop;

  if jsonb_array_length(errors) > 0 then
    return jsonb_build_object('ok', false, 'errors', errors);
  end if;

  -- Pass 2: write inside this one transaction.
  idx := 0;
  for r in select * from jsonb_array_elements(rows) loop
    idx := idx + 1;
    cat_name := trim(r ->> 'category');
    item_name := trim(r ->> 'name');
    variant := nullif(trim(r ->> 'variant'), '');
    unit_text := nullif(trim(r ->> 'unit'), '');
    min_text := nullif(trim(r ->> 'minimum'), '');

    select id into cat_id from public.categories
    where organization_id = org and lower(name) = lower(cat_name) and archived_at is null;
    if cat_id is null then
      insert into public.categories (organization_id, name, default_mode, default_unit)
      values (org, cat_name, 'exact', unit_text) returning id into cat_id;
      cats_created := cats_created + 1;
    end if;

    select id into item_id from public.items
    where organization_id = org and category_id = cat_id and lower(name) = lower(item_name)
      and coalesce(attributes ->> 'variant', '') = coalesce(variant, '') and archived_at is null;
    if item_id is null then
      insert into public.items (organization_id, category_id, name, unit, attributes, minimum)
      values (org, cat_id, item_name, unit_text,
              case when variant is null then '{}'::jsonb else jsonb_build_object('variant', variant) end,
              replace(min_text, ',', '.')::numeric)
      returning id into item_id;
      items_created := items_created + 1;
    else
      items_existing := items_existing + 1;
    end if;
  end loop;

  -- Opening counts: one stock check per location, so every counted position is verified.
  for grp in
    select l.id as location_id, l.name as location_name
    from (
      select distinct lower(trim(x ->> 'location')) as loc_key
      from jsonb_array_elements(rows) x
      where nullif(trim(x ->> 'quantity'), '') is not null
    ) k
    join public.locations l on l.organization_id = org and lower(l.name) = k.loc_key and l.archived_at is null
  loop
    select jsonb_agg(jsonb_build_object(
      'item_id', i.id,
      'counted_quantity', replace(trim(x ->> 'quantity'), ',', '.')::numeric))
    into count_lines
    from jsonb_array_elements(rows) x
    join public.categories c on c.organization_id = org and lower(c.name) = lower(trim(x ->> 'category')) and c.archived_at is null
    join public.items i on i.organization_id = org and i.category_id = c.id
      and lower(i.name) = lower(trim(x ->> 'name'))
      and coalesce(i.attributes ->> 'variant', '') = coalesce(nullif(trim(x ->> 'variant'), ''), '')
      and i.archived_at is null
    where nullif(trim(x ->> 'quantity'), '') is not null and lower(trim(x ->> 'location')) = lower(grp.location_name);

    perform public.post_count(org, gen_random_uuid(), grp.location_id, count_lines, 'Opening count (CSV import)');
    n := jsonb_array_length(count_lines);
    counted := counted + n;
  end loop;

  return jsonb_build_object('ok', true, 'categories_created', cats_created, 'items_created', items_created,
    'items_existing', items_existing, 'counted', counted);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function
  public.post_observation(uuid, uuid, jsonb),
  public.apply_setup(uuid, jsonb, jsonb, text),
  public.import_items(uuid, jsonb)
  from public, anon;
grant execute on function
  public.post_observation(uuid, uuid, jsonb),
  public.apply_setup(uuid, jsonb, jsonb, text),
  public.import_items(uuid, jsonb)
  to authenticated;

revoke all on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
