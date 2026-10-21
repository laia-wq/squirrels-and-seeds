-- Pilot feedback round 2: one way of working for every item.
-- Every item can have a count, a level and a note at the same time, so the old choice of
-- "how is this tracked?" is gone from the screens. Everything is counted exactly by
-- default, but a quantity is never forced: an item received or given out without a
-- number is simply written in the history, and the count is left alone.

update public.categories set default_mode = 'exact' where default_mode <> 'exact';
update public.items set mode_override = null where mode_override is not null;

-- ---------------------------------------------------------------------------
-- Receiving: a quantity is optional for every item. A number plus a place adds to the
-- count; without a number the receipt is history only.
-- ---------------------------------------------------------------------------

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
      if qty is not null and (mode = 'exact' or coalesce((l ->> 'count')::boolean, false)) and mode <> 'not_tracked' then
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
-- Giving out: with no place (an item that has no recorded stock) the give-out is
-- written in the history only, so anything can be handed out.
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

    if mode = 'exact' and loc is not null then
      perform app.check_stock_location(org, loc, true);
      reason := app.check_available(it.id, loc, qty, l ->> 'override_reason', policy);
      eff := 'ledger';
    else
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
