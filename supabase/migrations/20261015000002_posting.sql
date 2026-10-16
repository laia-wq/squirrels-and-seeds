-- Squirrels & Seeds: Phase 1 posting functions and stock positions.
-- Clients change stock only by calling these functions. Each one runs in a single
-- database transaction, is idempotent on (organization, client request id), and
-- checks the caller's role and location access itself.
--
-- Error codes the app can map to friendly messages:
--   42501  not allowed (wrong organization, role, or location)
--   23514  invalid input (unit mismatch, unknown location, empty receipt, ...)
--   SS001  recorded stock is too low: ask for an override reason and retry
--   SS002  recorded stock is too low and this organization blocks overrides
--   SS003  that transaction was already reversed, or cannot be reversed

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function app.require_member(org uuid, allowed text[] default array['admin', 'staff', 'volunteer', 'station'])
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  r text := app.role_in(org);
begin
  if r is null or not (r = any (allowed)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return r;
end;
$$;

create or replace function app.item_mode(item uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(i.mode_override, c.default_mode)
  from public.items i join public.categories c on c.id = i.category_id
  where i.id = item;
$$;

create or replace function app.check_stock_location(org uuid, loc uuid, need_distributable boolean default false)
returns void
language plpgsql stable security definer set search_path = public
as $$
declare
  l public.locations%rowtype;
begin
  select * into l from public.locations where id = loc and organization_id = org and archived_at is null;
  if not found then
    raise exception 'Unknown location' using errcode = '23514';
  end if;
  if not app.can_see_location(loc) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not l.holds_stock then
    raise exception '% does not hold stock', l.name using errcode = '23514';
  end if;
  if need_distributable and not l.distributable then
    raise exception 'Items at % are not available to give out', l.name using errcode = '23514';
  end if;
end;
$$;

-- Serializes work on one item at one location, then decides whether `qty` may go out.
-- Returns the override reason to store (null when stock covers it).
create or replace function app.check_available(item uuid, loc uuid, qty numeric, reason text, policy text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  bal numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(item::text || loc::text, 0));
  select coalesce(sum(quantity_delta), 0) into bal
  from public.movements where item_id = item and location_id = loc;
  if qty <= bal then
    return null;
  end if;
  if policy = 'block' then
    raise exception 'Only % recorded here; this organization does not allow going below the recorded count', bal
      using errcode = 'SS002';
  end if;
  if reason is null or length(trim(reason)) = 0 then
    raise exception 'Recorded stock is % but % was requested. Give a reason to continue.', bal, qty
      using errcode = 'SS001', hint = 'override_reason';
  end if;
  return trim(reason);
end;
$$;

create or replace function app.existing_txn(org uuid, request_id uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select id from public.transactions where organization_id = org and client_request_id = request_id;
$$;

create or replace function app.new_txn(org uuid, request_id uuid, k text, party uuid, ref text, note_text text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  txn uuid;
begin
  if party is not null and not exists (select 1 from public.parties where id = party and organization_id = org) then
    raise exception 'Unknown donor' using errcode = '23514';
  end if;
  insert into public.transactions (organization_id, kind, created_by, client_request_id, party_id, reference, note)
  values (org, k, auth.uid(), request_id, party, nullif(trim(ref), ''), nullif(trim(note_text), ''))
  returning id into txn;
  return txn;
end;
$$;

-- ---------------------------------------------------------------------------
-- Receive
-- lines: [{ item_id, quantity, unit?, location_id, unsorted?, value? }]
--     or [{ category_id?, description, quantity?, unit?, unsorted?, value? }]  (unitemized)
-- Exact items post a ledger movement. Every other mode, and every unitemized line,
-- is recorded as history only and never changes a balance or a level.
-- ---------------------------------------------------------------------------

create or replace function public.post_receive(
  org uuid, request_id uuid, lines jsonb,
  party uuid default null, reference text default null, note text default null)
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
    txn := app.new_txn(org, request_id, 'receive', party, reference, note);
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
      if qty is null or qty <= 0 then
        raise exception 'Enter a quantity greater than zero for %', it.name using errcode = '23514';
      end if;
      u := coalesce(nullif(l ->> 'unit', ''), it.unit);
      mode := app.item_mode(it.id);
      if mode = 'exact' then
        if loc is null then
          raise exception 'Choose where % is stored', it.name using errcode = '23514';
        end if;
        perform app.check_stock_location(org, loc, false);
        eff := 'ledger';
      else
        if loc is not null and not app.can_see_location(loc) then
          raise exception 'Not allowed' using errcode = '42501';
        end if;
        eff := 'history';
      end if;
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

  return jsonb_build_object('transaction_id', txn, 'duplicate', false, 'movements', moved);
end;
$$;

-- ---------------------------------------------------------------------------
-- Give out
-- lines: [{ item_id, quantity, location_id?, override_reason? }]
-- Exact items post a negative movement at location_id. Other modes are history only.
-- Going below the recorded balance needs an override reason (or is refused when the
-- organization's checkout_policy is 'block'); it never silently succeeds.
-- ---------------------------------------------------------------------------

create or replace function public.post_give(
  org uuid, request_id uuid, lines jsonb,
  reference text default null, note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  txn uuid;
  existing uuid;
  l jsonb;
  it public.items%rowtype;
  mode text;
  eff text;
  loc uuid;
  qty numeric;
  u text;
  reason text;
  policy text;
  line_id uuid;
  overrides int := 0;
begin
  perform app.require_member(org);
  existing := app.existing_txn(org, request_id);
  if existing is not null then
    return jsonb_build_object('transaction_id', existing, 'duplicate', true);
  end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then
    raise exception 'Add at least one item' using errcode = '23514';
  end if;
  select checkout_policy into policy from public.org_settings where organization_id = org;

  begin
    txn := app.new_txn(org, request_id, 'give', null, reference, note);
  exception when unique_violation then
    return jsonb_build_object('transaction_id', app.existing_txn(org, request_id), 'duplicate', true);
  end;

  for l in select * from jsonb_array_elements(lines) loop
    qty := nullif(l ->> 'quantity', '')::numeric;
    loc := nullif(l ->> 'location_id', '')::uuid;
    select * into it from public.items
    where id = nullif(l ->> 'item_id', '')::uuid and organization_id = org and archived_at is null;
    if not found then
      raise exception 'Unknown item' using errcode = '23514';
    end if;
    if qty is null or qty <= 0 then
      raise exception 'Enter a quantity greater than zero for %', it.name using errcode = '23514';
    end if;
    u := coalesce(nullif(l ->> 'unit', ''), it.unit);
    mode := app.item_mode(it.id);
    reason := null;

    if mode = 'exact' then
      if loc is null then
        raise exception 'Choose where % is coming from', it.name using errcode = '23514';
      end if;
      perform app.check_stock_location(org, loc, true);
      reason := app.check_available(it.id, loc, qty, l ->> 'override_reason', policy);
      eff := 'ledger';
    else
      if loc is not null and not app.can_see_location(loc) then
        raise exception 'Not allowed' using errcode = '42501';
      end if;
      eff := 'history';
    end if;

    insert into public.transaction_lines (
      organization_id, transaction_id, item_id, category_id, quantity, unit,
      effect, mode_at_posting, from_location_id, override_reason)
    values (org, txn, it.id, it.category_id, qty, u, eff, mode, loc, reason)
    returning id into line_id;

    if eff = 'ledger' then
      insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_by)
      values (org, line_id, it.id, loc, -qty, u, auth.uid());
      if reason is not null then
        overrides := overrides + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object('transaction_id', txn, 'duplicate', false, 'overrides', overrides);
end;
$$;

-- ---------------------------------------------------------------------------
-- Move between locations
-- lines: [{ item_id, quantity, from_location_id, to_location_id, override_reason? }]
-- Two paired movements. Creates no donation, no value, and no new stock overall.
-- ---------------------------------------------------------------------------

create or replace function public.post_move(
  org uuid, request_id uuid, lines jsonb, note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  txn uuid;
  existing uuid;
  l jsonb;
  it public.items%rowtype;
  mode text;
  eff text;
  src uuid;
  dst uuid;
  qty numeric;
  u text;
  reason text;
  policy text;
  line_id uuid;
begin
  perform app.require_member(org);
  existing := app.existing_txn(org, request_id);
  if existing is not null then
    return jsonb_build_object('transaction_id', existing, 'duplicate', true);
  end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then
    raise exception 'Add at least one item to move' using errcode = '23514';
  end if;
  select checkout_policy into policy from public.org_settings where organization_id = org;

  begin
    txn := app.new_txn(org, request_id, 'move', null, null, note);
  exception when unique_violation then
    return jsonb_build_object('transaction_id', app.existing_txn(org, request_id), 'duplicate', true);
  end;

  for l in select * from jsonb_array_elements(lines) loop
    qty := nullif(l ->> 'quantity', '')::numeric;
    src := nullif(l ->> 'from_location_id', '')::uuid;
    dst := nullif(l ->> 'to_location_id', '')::uuid;
    select * into it from public.items
    where id = nullif(l ->> 'item_id', '')::uuid and organization_id = org and archived_at is null;
    if not found then
      raise exception 'Unknown item' using errcode = '23514';
    end if;
    if qty is null or qty <= 0 then
      raise exception 'Enter a quantity greater than zero for %', it.name using errcode = '23514';
    end if;
    if src is null or dst is null or src = dst then
      raise exception 'Choose two different locations' using errcode = '23514';
    end if;
    u := coalesce(nullif(l ->> 'unit', ''), it.unit);
    mode := app.item_mode(it.id);
    reason := null;

    perform app.check_stock_location(org, src, false);
    perform app.check_stock_location(org, dst, false);
    if mode = 'exact' then
      reason := app.check_available(it.id, src, qty, l ->> 'override_reason', policy);
      eff := 'ledger';
    else
      eff := 'history';
    end if;

    insert into public.transaction_lines (
      organization_id, transaction_id, item_id, category_id, quantity, unit,
      effect, mode_at_posting, from_location_id, to_location_id, override_reason)
    values (org, txn, it.id, it.category_id, qty, u, eff, mode, src, dst, reason)
    returning id into line_id;

    if eff = 'ledger' then
      insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_by)
      values (org, line_id, it.id, src, -qty, u, auth.uid()),
             (org, line_id, it.id, dst, qty, u, auth.uid());
    end if;
  end loop;

  return jsonb_build_object('transaction_id', txn, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Count (stock check) of one location
-- lines: [{ item_id, counted_quantity }]
-- Records what was found, compares it with the expected balance, and posts an
-- adjustment for any difference. The first count of a position verifies it.
-- ---------------------------------------------------------------------------

create or replace function public.post_count(
  org uuid, request_id uuid, location uuid, lines jsonb, note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  txn uuid;
  existing uuid;
  l jsonb;
  it public.items%rowtype;
  counted numeric;
  expected numeric;
  line_id uuid;
  variances jsonb := '[]'::jsonb;
begin
  perform app.require_member(org);
  existing := app.existing_txn(org, request_id);
  if existing is not null then
    return jsonb_build_object('transaction_id', existing, 'duplicate', true);
  end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then
    raise exception 'Count at least one item' using errcode = '23514';
  end if;
  perform app.check_stock_location(org, location, false);

  begin
    txn := app.new_txn(org, request_id, 'count', null, null, note);
  exception when unique_violation then
    return jsonb_build_object('transaction_id', app.existing_txn(org, request_id), 'duplicate', true);
  end;

  for l in select * from jsonb_array_elements(lines) loop
    counted := nullif(l ->> 'counted_quantity', '')::numeric;
    select * into it from public.items
    where id = nullif(l ->> 'item_id', '')::uuid and organization_id = org and archived_at is null;
    if not found then
      raise exception 'Unknown item' using errcode = '23514';
    end if;
    if counted is null or counted < 0 then
      raise exception 'Enter the number found for % (zero is allowed)', it.name using errcode = '23514';
    end if;
    if app.item_mode(it.id) <> 'exact' then
      raise exception '% is not tracked by exact count', it.name using errcode = '23514';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(it.id::text || location::text, 0));
    select coalesce(sum(quantity_delta), 0) into expected
    from public.movements where item_id = it.id and location_id = location;

    insert into public.transaction_lines (
      organization_id, transaction_id, item_id, category_id, quantity, unit,
      effect, mode_at_posting, to_location_id, expected_quantity)
    values (org, txn, it.id, it.category_id, counted, it.unit, 'ledger', 'exact', location, expected)
    returning id into line_id;

    if counted <> expected then
      insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_by)
      values (org, line_id, it.id, location, counted - expected, it.unit, auth.uid());
      variances := variances || jsonb_build_object(
        'item_id', it.id, 'expected', expected, 'counted', counted, 'difference', counted - expected);
    end if;
  end loop;

  return jsonb_build_object('transaction_id', txn, 'duplicate', false, 'variances', variances);
end;
$$;

-- ---------------------------------------------------------------------------
-- Undo / correct: post a reversing transaction linked to the original.
-- Volunteers and stations may undo their own entry within 10 minutes (not counts);
-- staff and admins may reverse any receive, give, move or count.
-- ---------------------------------------------------------------------------

create or replace function public.reverse_transaction(
  org uuid, request_id uuid, txn uuid, reason text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r text;
  orig public.transactions%rowtype;
  existing uuid;
  newtxn uuid;
  ol public.transaction_lines%rowtype;
  nl uuid;
begin
  r := app.require_member(org);
  existing := app.existing_txn(org, request_id);
  if existing is not null then
    return jsonb_build_object('transaction_id', existing, 'duplicate', true);
  end if;

  select * into orig from public.transactions where id = txn and organization_id = org;
  if not found then
    raise exception 'Unknown transaction' using errcode = '23514';
  end if;
  if orig.kind in ('correct') then
    raise exception 'A correction cannot itself be reversed' using errcode = 'SS003';
  end if;
  if exists (select 1 from public.transactions where reverses_id = txn) then
    raise exception 'That entry was already reversed' using errcode = 'SS003';
  end if;
  if r not in ('admin', 'staff') then
    if orig.kind = 'count' or orig.created_by is distinct from auth.uid()
       or now() - orig.created_at > interval '10 minutes' then
      raise exception 'Only staff can change this entry now' using errcode = '42501';
    end if;
  end if;

  begin
    insert into public.transactions (organization_id, kind, created_by, client_request_id, reverses_id, note)
    values (org, 'correct', auth.uid(), request_id, txn, nullif(trim(reason), ''))
    returning id into newtxn;
  exception when unique_violation then
    return jsonb_build_object('transaction_id', app.existing_txn(org, request_id), 'duplicate', true);
  end;

  for ol in select * from public.transaction_lines where transaction_id = txn order by id loop
    insert into public.transaction_lines (
      organization_id, transaction_id, item_id, category_id, description, quantity, unit,
      effect, mode_at_posting, from_location_id, to_location_id, unsorted)
    values (org, newtxn, ol.item_id, ol.category_id, ol.description, ol.quantity, ol.unit,
      ol.effect, ol.mode_at_posting, ol.from_location_id, ol.to_location_id, ol.unsorted)
    returning id into nl;

    insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_by)
    select org, nl, m.item_id, m.location_id, -m.quantity_delta, m.unit, auth.uid()
    from public.movements m where m.transaction_line_id = ol.id;
  end loop;

  return jsonb_build_object('transaction_id', newtxn, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Stock positions: one row per item and location that has ever been counted or moved.
-- balance is the sum of the ledger (a count posts an adjustment, so it is also
-- "last count plus later movements"). Status tells screens how far to trust it:
--   not_verified     no count yet, so there is no verified opening quantity
--   recount_needed   negative balance, or an override since the last count
--   stale            last count is older than the recheck interval
--   fresh            counted within the recheck interval
-- Runs with the caller's rights, so restricted locations stay hidden.
-- ---------------------------------------------------------------------------

create view public.stock_positions with (security_invoker = true) as
with keys as (
  select item_id, location_id from public.movements
  union
  select l.item_id, l.to_location_id
  from public.transaction_lines l join public.transactions t on t.id = l.transaction_id
  where t.kind = 'count' and l.item_id is not null
),
sums as (
  select item_id, location_id,
         sum(quantity_delta) as balance,
         count(*) as movement_count,
         max(created_at) as last_movement_at
  from public.movements group by item_id, location_id
),
last_counts as (
  select distinct on (l.item_id, l.to_location_id)
         l.item_id, l.to_location_id as location_id,
         l.quantity as counted_quantity, t.created_at as counted_at, t.created_by as counted_by
  from public.transaction_lines l join public.transactions t on t.id = l.transaction_id
  where t.kind = 'count' and l.item_id is not null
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
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on public.stock_positions from anon, authenticated;
grant select on public.stock_positions to authenticated;

revoke all on function
  public.post_receive(uuid, uuid, jsonb, uuid, text, text),
  public.post_give(uuid, uuid, jsonb, text, text),
  public.post_move(uuid, uuid, jsonb, text),
  public.post_count(uuid, uuid, uuid, jsonb, text),
  public.reverse_transaction(uuid, uuid, uuid, text)
  from public, anon;
grant execute on function
  public.post_receive(uuid, uuid, jsonb, uuid, text, text),
  public.post_give(uuid, uuid, jsonb, text, text),
  public.post_move(uuid, uuid, jsonb, text),
  public.post_count(uuid, uuid, uuid, jsonb, text),
  public.reverse_transaction(uuid, uuid, uuid, text)
  to authenticated;

-- app.* helpers are internal; only the policies and posting functions need them.
revoke all on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
