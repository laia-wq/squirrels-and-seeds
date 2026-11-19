-- Programs, and best-before / frozen dates on received food.
--
-- 1. Programs. Some organizations run several programs from the same places, and the stock paid for by one program
--    may not be used by another (for example a community meal program under a larger association). An item or a drive
--    can belong to a program; with none, it belongs to the whole organization. Places stay shared.
-- 2. Food dates. A received line can carry a best-before date and a "frozen on" date. A view lists the batches whose
--    date is close, so the team knows what to check.
-- 3. The spreadsheet import understands an optional "program" column.

-- ---------------------------------------------------------------------------
-- 1. Programs
-- ---------------------------------------------------------------------------

create table public.programs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  note             text,
  created_at       timestamptz not null default now(),
  archived_at      timestamptz
);
create unique index programs_org_name_idx on public.programs (organization_id, lower(btrim(name))) where archived_at is null;

alter table public.programs enable row level security;
create policy programs_select on public.programs for select to authenticated
  using (app.is_member(organization_id));
create policy programs_insert on public.programs for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy programs_update on public.programs for update to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));

revoke all on public.programs from anon, authenticated;
grant select, insert, update on public.programs to authenticated;

create trigger audit_programs after insert or update or delete on public.programs
  for each row execute function app.audit_change();

alter table public.items  add column program_id uuid references public.programs (id);
alter table public.drives add column program_id uuid references public.programs (id);
create index items_program_idx  on public.items  (program_id) where program_id is not null;
create index drives_program_idx on public.drives (program_id) where program_id is not null;

-- A program can only be used by its own organization.
create or replace function app.check_program()
returns trigger
language plpgsql
as $$
begin
  if new.program_id is not null
     and not exists (select 1 from public.programs p where p.id = new.program_id and p.organization_id = new.organization_id) then
    raise exception 'Unknown program' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger items_check_program  before insert or update of program_id on public.items
  for each row execute function app.check_program();
create trigger drives_check_program before insert or update of program_id on public.drives
  for each row execute function app.check_program();

-- ---------------------------------------------------------------------------
-- 2. Best-before and frozen dates on received lines
-- ---------------------------------------------------------------------------

alter table public.transaction_lines add column expires_on date;
alter table public.transaction_lines add column frozen_on  date;
-- Estimated values are hidden from most people by column privileges, so new columns have to be granted by name.
grant select (expires_on, frozen_on) on public.transaction_lines to authenticated;

create or replace view public.batch_expiry with (security_invoker = true) as
select l.id as line_id,
       t.organization_id,
       l.item_id,
       l.to_location_id as location_id,
       l.quantity,
       l.unit,
       l.expires_on,
       l.frozen_on,
       t.created_at as received_at,
       t.id as transaction_id
from public.transaction_lines l
join public.transactions t on t.id = l.transaction_id
where t.kind = 'receive' and t.reverses_id is null
  and l.item_id is not null and l.expires_on is not null
  and l.quantity is not null and l.quantity > 0
  and (l.to_location_id is null or app.can_see_location(l.to_location_id))
  and not exists (select 1 from public.transactions r where r.reverses_id = t.id);

revoke all on public.batch_expiry from anon, authenticated;
grant select on public.batch_expiry to authenticated;

-- Receiving: the same function as before, with the two dates added to each line.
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
  exp_on date;
  froz_on date;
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
    begin
      exp_on := nullif(l ->> 'expires_on', '')::date;
      froz_on := nullif(l ->> 'frozen_on', '')::date;
    exception when others then
      raise exception 'That date is not valid' using errcode = '23514';
    end;
    if froz_on is not null and froz_on > current_date + 1 then
      raise exception 'The frozen date cannot be in the future' using errcode = '23514';
    end if;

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
      value_status, value_amount, value_currency, value_method, value_source, value_estimated_on, value_note,
      expires_on, frozen_on)
    values (
      org, txn, it.id, coalesce(cat, it.category_id), desc_text, qty, u,
      eff, mode, loc, coalesce((l ->> 'unsorted')::boolean, false),
      nullif(v ->> 'status', ''), nullif(v ->> 'amount', '')::numeric, nullif(v ->> 'currency', ''),
      nullif(v ->> 'method', ''), nullif(v ->> 'source', ''), nullif(v ->> 'estimated_on', '')::date,
      nullif(v ->> 'note', ''),
      exp_on, froz_on)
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

-- Which details are asked for when receiving: the two new dates join the list.
create or replace function public.set_receive_fields(org uuid, fields jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform app.require_member(org, array['admin', 'staff']);
  if fields is null or jsonb_typeof(fields) <> 'object' then
    raise exception 'Settings must be an object' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_each_text(fields) e
    where e.key not in ('donor', 'level', 'where', 'minimum', 'expiry', 'frozen')
       or e.value not in ('off', 'optional', 'required')
       or (e.key = 'donor' and e.value = 'off')
  ) then
    raise exception 'That setting is not valid' using errcode = '23514';
  end if;
  update public.org_settings
     set receive_fields = fields, updated_at = now(), updated_by = auth.uid()
   where organization_id = org;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Spreadsheet import with an optional "program" column
-- An item is the same item only within the same program, so two programs can each keep their own "Canned soup".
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
  prog_name text;
  prog uuid;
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
    prog_name := nullif(trim(r ->> 'program'), '');
    prog := null;

    if prog_name is not null then
      select id into prog from public.programs
      where organization_id = org and lower(btrim(name)) = lower(prog_name) and archived_at is null;
      if prog is null then
        errors := errors || jsonb_build_object('row', idx + 1,
          'message', format('Program "%s" was not found; add it in Settings first', prog_name));
      end if;
    end if;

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
          and coalesce(attributes ->> 'variant', '') = coalesce(variant, '') and archived_at is null
          and program_id is not distinct from prog;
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
                    lower(coalesce(variant, '')) || '|' || lower(coalesce(loc_name, '')) || '|' || lower(coalesce(prog_name, ''));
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
    prog_name := nullif(trim(r ->> 'program'), '');
    prog := null;
    if prog_name is not null then
      select id into prog from public.programs
      where organization_id = org and lower(btrim(name)) = lower(prog_name) and archived_at is null;
    end if;

    select id into cat_id from public.categories
    where organization_id = org and lower(name) = lower(cat_name) and archived_at is null;
    if cat_id is null then
      insert into public.categories (organization_id, name, default_mode, default_unit)
      values (org, cat_name, 'exact', unit_text) returning id into cat_id;
      cats_created := cats_created + 1;
    end if;

    select id into item_id from public.items
    where organization_id = org and category_id = cat_id and lower(name) = lower(item_name)
      and coalesce(attributes ->> 'variant', '') = coalesce(variant, '') and archived_at is null
      and program_id is not distinct from prog;
    if item_id is null then
      insert into public.items (organization_id, category_id, name, unit, attributes, minimum, program_id)
      values (org, cat_id, item_name, unit_text,
              case when variant is null then '{}'::jsonb else jsonb_build_object('variant', variant) end,
              replace(min_text, ',', '.')::numeric, prog)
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
      and i.program_id is not distinct from (
        select p.id from public.programs p
        where p.organization_id = org and p.archived_at is null
          and lower(btrim(p.name)) = lower(nullif(trim(x ->> 'program'), '')))
    where nullif(trim(x ->> 'quantity'), '') is not null and lower(trim(x ->> 'location')) = lower(grp.location_name);

    perform public.post_count(org, gen_random_uuid(), grp.location_id, count_lines, 'Opening count (CSV import)');
    n := jsonb_array_length(count_lines);
    counted := counted + n;
  end loop;

  return jsonb_build_object('ok', true, 'categories_created', cats_created, 'items_created', items_created,
    'items_existing', items_existing, 'counted', counted);
end;
$$;

revoke all on function public.post_receive(uuid, uuid, jsonb, uuid, text, text, uuid, uuid, boolean) from public, anon;
grant execute on function public.post_receive(uuid, uuid, jsonb, uuid, text, text, uuid, uuid, boolean) to authenticated;
revoke all on function public.set_receive_fields(uuid, jsonb) from public, anon;
grant execute on function public.set_receive_fields(uuid, jsonb) to authenticated;
revoke all on function public.import_items(uuid, jsonb) from public, anon;
grant execute on function public.import_items(uuid, jsonb) to authenticated;
