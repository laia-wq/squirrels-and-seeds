-- Squirrels & Seeds: pilot feedback round 1
--   * A level (Out, Low, Okay, Plenty) can be recorded for ANY item, alongside a count or a
--     weight. The level is its own signal: it never replaces or hides a quantity.
--   * Quantity is optional when receiving an item that is not counted exactly.
--   * Organizations can say, in their own words, what each level means.
--   * Donors can be saved with only contact details, from the receiving screen.
--   * A one-row-per-supporter summary for the Supporters list.

-- ---------------------------------------------------------------------------
-- Levels and notes for every item
-- ---------------------------------------------------------------------------

create or replace function public.post_observation(org uuid, request_id uuid, observations jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o jsonb;
  it public.items%rowtype;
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
    k := o ->> 'kind';
    loc := nullif(o ->> 'location_id', '')::uuid;
    perform app.check_stock_location(org, loc, false);
    lvl := null;
    note_text := null;

    if k = 'level' then
      lvl := o ->> 'level';
      if lvl is null or lvl not in ('unknown', 'out', 'low', 'okay', 'plenty') then
        raise exception 'Choose Unknown, Out, Low, Okay or Plenty for %', it.name using errcode = '23514';
      end if;
    elsif k = 'where' then
      note_text := nullif(trim(o ->> 'note'), '');
      if note_text is null then
        raise exception 'Say where % can be found', it.name using errcode = '23514';
      end if;
    else
      raise exception 'Unknown observation kind' using errcode = '23514';
    end if;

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
-- item_state: a count and a level are two separate signals, combined for "running low".
--   short  any fresh signal says short
--   ok     no fresh signal says short, and at least one fresh signal says fine
--   check  signals exist but are stale, unknown or flagged
--   unknown nothing recorded
--   untracked  nothing recorded and not counted
-- Totals and levels are always reported separately and never merged into one number.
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
),
signals as (
  select it.*, p.total, lvs.last_observed_at, lvs.lowest_fresh_rank,
    case when it.mode = 'exact' then
      case
        when coalesce(p.relevant, 0) = 0 then 'unknown'
        when not p.all_fresh then 'check'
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
    when s.count_state = 'ok' or s.level_state = 'ok' then 'ok'
    when s.count_state = 'check' or s.level_state = 'check' then 'check'
    else 'unknown'
  end as state,
  case
    when s.mode = 'exact' and s.total is not null and coalesce(s.target, s.minimum) is not null
      then greatest(coalesce(s.target, s.minimum) - s.total, 0)
  end as shortfall
from signals s;

revoke all on public.item_state from anon, authenticated;
grant select on public.item_state to authenticated;

-- ---------------------------------------------------------------------------
-- Level meanings, in the organization's own words
-- ---------------------------------------------------------------------------

alter table public.org_settings add column level_hints jsonb not null default '{}'::jsonb;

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
    level_hints = case when settings ? 'level_hints' then settings -> 'level_hints' else s.level_hints end,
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
-- Receiving: quantity is optional for items that are not counted exactly
-- ---------------------------------------------------------------------------

drop function if exists public.post_receive(uuid, uuid, jsonb, uuid, text, text, uuid, uuid, boolean);

create or replace function public.post_receive(
  org uuid, request_id uuid, lines jsonb,
  party uuid default null, reference text default null, note text default null,
  drive uuid default null, pledge uuid default null, complete_pledge boolean default false)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  txn uuid;
  existing uuid;
  l jsonb;
  v jsonb;
  it public.items%rowtype;
  mode text;
  eff text;
  loc uuid;
  qty numeric;
  u text;
  desc_text text;
  cat uuid;
  line_id uuid;
  moved int := 0;
begin
  perform app.require_member(org);
  existing := app.existing_txn(org, request_id);
  if existing is not null then
    return jsonb_build_object('transaction_id', existing, 'duplicate', true);
  end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then
    raise exception 'A receipt needs at least one line' using errcode = '23514';
  end if;

  begin
    txn := app.new_txn(org, request_id, 'receive', party, reference, note, drive, pledge);
  exception when unique_violation then
    return jsonb_build_object('transaction_id', app.existing_txn(org, request_id), 'duplicate', true);
  end;

  for l in select * from jsonb_array_elements(lines) loop
    v := l -> 'value';
    qty := nullif(l ->> 'quantity', '')::numeric;
    loc := nullif(l ->> 'location_id', '')::uuid;
    desc_text := nullif(trim(l ->> 'description'), '');
    cat := nullif(l ->> 'category_id', '')::uuid;

    if nullif(l ->> 'item_id', '') is not null then
      select * into it from public.items
      where id = (l ->> 'item_id')::uuid and organization_id = org and archived_at is null;
      if not found then
        raise exception 'Unknown item' using errcode = '23514';
      end if;
      mode := app.item_mode(it.id);
      if qty is not null and qty <= 0 then
        raise exception 'Enter a quantity greater than zero for %, or leave it blank', it.name using errcode = '23514';
      end if;
      if mode = 'exact' then
        if qty is null then
          raise exception 'Enter how many of % came in', it.name using errcode = '23514';
        end if;
        if loc is null then
          raise exception 'Choose where % is stored', it.name using errcode = '23514';
        end if;
        perform app.check_stock_location(org, loc, false);
        eff := 'ledger';
      elsif coalesce((l ->> 'count')::boolean, false) and qty is not null and loc is not null then
        -- An item that is mainly tracked by level can still have its received amount added
        -- to a count, so a number and a level live side by side.
        perform app.check_stock_location(org, loc, false);
        eff := 'ledger';
      else
        if loc is not null and not app.can_see_location(loc) then
          raise exception 'Not allowed' using errcode = '42501';
        end if;
        eff := 'history';
      end if;
      u := case when qty is null then null else coalesce(nullif(l ->> 'unit', ''), it.unit) end;
    else
      it := null;
      mode := null;
      eff := 'history';
      u := nullif(l ->> 'unit', '');
      if cat is not null and not exists (select 1 from public.categories where id = cat and organization_id = org) then
        raise exception 'Unknown category' using errcode = '23514';
      end if;
      if loc is not null and not app.can_see_location(loc) then
        raise exception 'Not allowed' using errcode = '42501';
      end if;
    end if;

    insert into public.transaction_lines (
      organization_id, transaction_id, item_id, category_id, description, quantity, unit,
      effect, mode_at_posting, to_location_id, unsorted,
      value_status, value_amount, value_currency, value_method, value_source, value_estimated_on, value_note)
    values (
      org, txn, it.id, coalesce(cat, it.category_id), desc_text, qty, u,
      eff, mode, loc, coalesce((l ->> 'unsorted')::boolean, false),
      nullif(v ->> 'status', ''), nullif(v ->> 'amount', '')::numeric, nullif(v ->> 'currency', ''),
      nullif(v ->> 'method', ''), nullif(v ->> 'source', ''), nullif(v ->> 'estimated_on', '')::date,
      nullif(v ->> 'note', ''))
    returning id into line_id;

    if eff = 'ledger' then
      insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_by)
      values (org, line_id, it.id, loc, qty, u, auth.uid());
      moved := moved + 1;
    end if;
  end loop;

  if complete_pledge and pledge is not null then
    update public.pledges set status = 'fulfilled' where id = pledge and organization_id = org and status = 'promised';
  end if;

  return jsonb_build_object('transaction_id', txn, 'duplicate', false, 'movements', moved);
end;
$$;

-- ---------------------------------------------------------------------------
-- Donors: save from the receiving screen, with or without a name
-- A name, an email or a phone number is enough. Existing contact details are never
-- overwritten by a volunteer; staff can edit them on the Supporters screen.
-- ---------------------------------------------------------------------------

create or replace function public.save_donor(
  org uuid, donor_name text default null, donor_email text default null, donor_phone text default null,
  party_kind text default 'donor')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  nm text := nullif(trim(donor_name), '');
  em text := lower(nullif(trim(donor_email), ''));
  ph text := nullif(trim(donor_phone), '');
  found_party public.parties%rowtype;
  new_id uuid;
  was_created boolean := false;
begin
  perform app.require_member(org);
  if nm is null and em is null and ph is null then
    raise exception 'Enter a name, an email or a phone number' using errcode = '23514';
  end if;
  if em is not null and em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'That does not look like an email address' using errcode = '23514';
  end if;

  if nm is not null then
    select * into found_party from public.parties
    where organization_id = org and lower(name) = lower(nm) order by created_at limit 1;
  elsif em is not null then
    select p.* into found_party from public.parties p
    join public.party_contacts c on c.party_id = p.id
    where p.organization_id = org and lower(c.email) = em order by p.created_at limit 1;
  end if;

  if found_party.id is null then
    insert into public.parties (organization_id, name, type)
    values (org, coalesce(nm, 'Unnamed donor'), party_kind)
    returning id into new_id;
    was_created := true;
  else
    new_id := found_party.id;
  end if;

  if em is not null or ph is not null then
    insert into public.party_contacts (party_id, organization_id, email, phone)
    values (new_id, org, em, ph)
    on conflict (party_id) do update
      set email = coalesce(public.party_contacts.email, excluded.email),
          phone = coalesce(public.party_contacts.phone, excluded.phone);
  end if;

  return jsonb_build_object('party_id', new_id, 'created', was_created);
end;
$$;

-- ---------------------------------------------------------------------------
-- Supporter summary for the list screen
-- ---------------------------------------------------------------------------

create view public.party_summary with (security_invoker = true) as
select p.organization_id, p.id as party_id,
  (select max(r.created_at) from public.receipt_lines r where r.party_id = p.id) as last_gift_at,
  (select count(distinct r.transaction_id) from public.receipt_lines r where r.party_id = p.id) as gifts,
  (select count(*) from public.drives d where d.organizer_id = p.id) as drives_organized,
  (select count(*) from public.pledges pl where pl.party_id = p.id and pl.status = 'promised') as open_promises,
  (select min(f.due_on) from public.follow_ups f where f.party_id = p.id and f.status = 'open') as next_follow_up,
  exists (select 1 from public.party_contacts c where c.party_id = p.id and (c.email is not null or c.phone is not null)) as has_contact
from public.parties p;

revoke all on public.party_summary from anon, authenticated;
grant select on public.party_summary to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function
  public.post_observation(uuid, uuid, jsonb),
  public.apply_setup(uuid, jsonb, jsonb, text),
  public.post_receive(uuid, uuid, jsonb, uuid, text, text, uuid, uuid, boolean),
  public.save_donor(uuid, text, text, text, text)
  from public, anon;
grant execute on function
  public.post_observation(uuid, uuid, jsonb),
  public.apply_setup(uuid, jsonb, jsonb, text),
  public.post_receive(uuid, uuid, jsonb, uuid, text, text, uuid, uuid, boolean),
  public.save_donor(uuid, text, text, text, text)
  to authenticated;

revoke all on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
