-- Squirrels & Seeds: Phase 3
-- Drives, pledges, targets, follow-ups, and a pickups table (screens come later).
--
-- Rules carried through:
--   * A pledge is a promise. It never counts as received and never changes stock.
--   * Progress compares like with like: a target in "kg" only counts receipts in "kg".
--     Receipts in other units are listed separately, never converted.
--   * An anonymous receipt has no party row.
--   * Reversed receipts stop counting everywhere.

-- ---------------------------------------------------------------------------
-- Drives
-- ---------------------------------------------------------------------------

create table public.drives (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  series_id        uuid not null default gen_random_uuid(),
  name             text not null check (length(trim(name)) > 0),
  organizer_id     uuid references public.parties (id),
  starts_on        date,
  ends_on          date,
  status           text not null default 'planned' check (status in ('planned', 'open', 'closed')),
  note             text,
  created_at       timestamptz not null default now(),
  created_by       uuid references auth.users (id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index drives_org_idx on public.drives (organization_id, starts_on desc);
create index drives_series_idx on public.drives (series_id);

create table public.drive_locations (
  drive_id         uuid not null references public.drives (id) on delete cascade,
  location_id      uuid not null references public.locations (id),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  primary key (drive_id, location_id)
);

create table public.drive_targets (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  drive_id         uuid not null references public.drives (id) on delete cascade,
  category_id      uuid references public.categories (id),
  item_id          uuid references public.items (id),
  quantity         numeric not null check (quantity > 0),
  unit             text not null check (length(trim(unit)) > 0),
  check (category_id is not null or item_id is not null)
);
create index drive_targets_drive_idx on public.drive_targets (drive_id);

create table public.pledges (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  drive_id             uuid references public.drives (id),
  party_id             uuid not null references public.parties (id),
  description          text not null check (length(trim(description)) > 0),
  quantity             numeric check (quantity is null or quantity > 0),
  unit                 text,
  quantity_approximate boolean not null default false,
  expected_on          date,
  status               text not null default 'promised' check (status in ('promised', 'fulfilled', 'cancelled')),
  created_at           timestamptz not null default now(),
  created_by           uuid references auth.users (id),
  check (quantity is null or unit is not null)
);
create index pledges_drive_idx on public.pledges (drive_id);

create table public.follow_ups (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  party_id         uuid references public.parties (id),
  drive_id         uuid references public.drives (id),
  due_on           date not null,
  body             text not null check (length(trim(body)) > 0),
  status           text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  origin           text not null default 'manual' check (origin in ('manual', 'suggested')),
  created_at       timestamptz not null default now(),
  created_by       uuid references auth.users (id),
  done_at          timestamptz
);
create index follow_ups_due_idx on public.follow_ups (organization_id, status, due_on);

-- Logistics is represented in the model now; the screens arrive later.
create table public.pickups (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  drive_id         uuid references public.drives (id),
  pledge_id        uuid references public.pledges (id),
  party_id         uuid references public.parties (id),
  scheduled_at     timestamptz,
  place            text,
  status           text not null default 'planned' check (status in ('planned', 'done', 'cancelled')),
  note             text,
  created_at       timestamptz not null default now(),
  created_by       uuid references auth.users (id)
);

-- A receipt can say which drive and pledge it belongs to.
alter table public.transactions add column drive_id uuid references public.drives (id);
alter table public.transactions add column pledge_id uuid references public.pledges (id);
create index transactions_drive_idx on public.transactions (drive_id) where drive_id is not null;
create index transactions_party_idx on public.transactions (party_id) where party_id is not null;

-- ---------------------------------------------------------------------------
-- Row-level security: members read; staff and admins write
-- ---------------------------------------------------------------------------

alter table public.drives          enable row level security;
alter table public.drive_locations enable row level security;
alter table public.drive_targets   enable row level security;
alter table public.pledges         enable row level security;
alter table public.follow_ups      enable row level security;
alter table public.pickups         enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['drives', 'drive_targets', 'pledges', 'follow_ups', 'pickups'] loop
    execute format('create policy %I on public.%I for select to authenticated using (app.is_member(organization_id))',
      t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (app.has_role(organization_id, array[''admin'', ''staff'']))',
      t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (app.has_role(organization_id, array[''admin'', ''staff''])) with check (app.has_role(organization_id, array[''admin'', ''staff'']))',
      t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (app.has_role(organization_id, array[''admin'', ''staff'']))',
      t || '_delete', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_change()',
      'audit_' || t, t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Follow-ups name donors and are for staff, not for volunteers at the counter.
drop policy follow_ups_select on public.follow_ups;
create policy follow_ups_select on public.follow_ups for select to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']));

create policy drive_locations_select on public.drive_locations for select to authenticated
  using (app.is_member(organization_id) and app.can_see_location(location_id));
create policy drive_locations_insert on public.drive_locations for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy drive_locations_delete on public.drive_locations for delete to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']));
revoke all on public.drive_locations from anon, authenticated;
grant select, insert, delete on public.drive_locations to authenticated;

-- ---------------------------------------------------------------------------
-- Receipts can carry a drive and a pledge
-- ---------------------------------------------------------------------------

drop function if exists public.post_receive(uuid, uuid, jsonb, uuid, text, text);
drop function if exists app.new_txn(uuid, uuid, text, uuid, text, text);

create or replace function app.new_txn(
  org uuid, request_id uuid, k text, party uuid, ref text, note_text text,
  drive uuid default null, pledge uuid default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  txn uuid;
  p public.pledges%rowtype;
  eff_party uuid := party;
  eff_drive uuid := drive;
begin
  if pledge is not null then
    select * into p from public.pledges where id = pledge and organization_id = org;
    if not found then
      raise exception 'Unknown pledge' using errcode = '23514';
    end if;
    eff_party := coalesce(eff_party, p.party_id);
    eff_drive := coalesce(eff_drive, p.drive_id);
  end if;
  if eff_party is not null and not exists (select 1 from public.parties where id = eff_party and organization_id = org) then
    raise exception 'Unknown donor' using errcode = '23514';
  end if;
  if eff_drive is not null and not exists (select 1 from public.drives where id = eff_drive and organization_id = org) then
    raise exception 'Unknown drive' using errcode = '23514';
  end if;
  insert into public.transactions
    (organization_id, kind, created_by, client_request_id, party_id, reference, note, drive_id, pledge_id)
  values (org, k, auth.uid(), request_id, eff_party, nullif(trim(ref), ''), nullif(trim(note_text), ''), eff_drive, pledge)
  returning id into txn;
  return txn;
end;
$$;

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

  if complete_pledge and pledge is not null then
    update public.pledges set status = 'fulfilled' where id = pledge and organization_id = org and status = 'promised';
  end if;

  return jsonb_build_object('transaction_id', txn, 'duplicate', false, 'movements', moved);
end;
$$;

-- ---------------------------------------------------------------------------
-- Live receipts and the progress views
-- ---------------------------------------------------------------------------

create view public.receipt_lines with (security_invoker = true) as
select t.organization_id, t.id as transaction_id, t.drive_id, t.party_id, t.pledge_id, t.created_at,
       l.id as line_id, l.item_id, l.category_id, l.description, l.quantity, l.unit, l.effect, l.unsorted
from public.transactions t
join public.transaction_lines l on l.transaction_id = t.id
where t.kind = 'receive'
  and not exists (select 1 from public.transactions r where r.reverses_id = t.id);

-- Received against each target, counting only receipts in the target's own unit.
create view public.drive_target_progress with (security_invoker = true) as
select tg.organization_id, tg.drive_id, tg.id as target_id, tg.category_id, tg.item_id,
       tg.quantity as target_quantity, tg.unit,
       coalesce(sum(r.quantity) filter (where r.unit = tg.unit), 0) as received_quantity,
       count(r.line_id) filter (where r.unit = tg.unit) as received_lines
from public.drive_targets tg
left join public.receipt_lines r
  on r.drive_id = tg.drive_id
 and ((tg.item_id is not null and r.item_id = tg.item_id)
   or (tg.item_id is null and tg.category_id is not null and r.category_id = tg.category_id))
group by tg.id;

-- Everything received for a drive, by unit, whether or not it matches a target.
create view public.drive_received_by_unit with (security_invoker = true) as
select r.organization_id, r.drive_id, r.unit,
       sum(r.quantity) as quantity,
       count(*) as lines,
       count(*) filter (where r.item_id is null) as unitemized_lines,
       count(distinct r.transaction_id) as receipts
from public.receipt_lines r
where r.drive_id is not null
group by r.organization_id, r.drive_id, r.unit;

-- Promised, not received: shown beside progress, never added to it.
create view public.drive_pledged with (security_invoker = true) as
select p.organization_id, p.drive_id, p.unit, p.quantity_approximate,
       sum(p.quantity) as quantity,
       count(*) as pledges
from public.pledges p
where p.status = 'promised' and p.drive_id is not null
group by p.organization_id, p.drive_id, p.unit, p.quantity_approximate;

-- What each supporter has given, by year and unit.
create view public.party_history with (security_invoker = true) as
select r.organization_id, r.party_id, extract(year from r.created_at)::int as year, r.unit,
       sum(r.quantity) as quantity,
       count(distinct r.transaction_id) as receipts
from public.receipt_lines r
where r.party_id is not null
group by r.organization_id, r.party_id, extract(year from r.created_at), r.unit;

revoke all on public.receipt_lines, public.drive_target_progress, public.drive_received_by_unit,
  public.drive_pledged, public.party_history from anon, authenticated;
grant select on public.receipt_lines, public.drive_target_progress, public.drive_received_by_unit,
  public.drive_pledged, public.party_history to authenticated;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Any member can add a donor by name while receiving. An exact-name match is
-- reused instead of creating a duplicate. Contact details are added by staff later.
create or replace function public.find_or_create_party(org uuid, party_name text, party_type text default 'donor')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  existing public.parties%rowtype;
  new_id uuid;
begin
  perform app.require_member(org);
  if nullif(trim(party_name), '') is null then
    raise exception 'Enter a name' using errcode = '23514';
  end if;
  select * into existing from public.parties
  where organization_id = org and lower(name) = lower(trim(party_name))
  order by created_at limit 1;
  if found then
    return jsonb_build_object('party_id', existing.id, 'created', false);
  end if;
  insert into public.parties (organization_id, name, type)
  values (org, trim(party_name), party_type)
  returning id into new_id;
  return jsonb_build_object('party_id', new_id, 'created', true);
end;
$$;

-- Start next year's drive from an earlier one: same series, organizer, collection
-- points and targets, no pledges and no receipts.
create or replace function public.duplicate_drive(
  org uuid, source uuid, new_name text default null, new_starts date default null, new_ends date default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  d public.drives%rowtype;
  new_id uuid;
begin
  perform app.require_member(org, array['admin', 'staff']);
  select * into d from public.drives where id = source and organization_id = org;
  if not found then
    raise exception 'Unknown drive' using errcode = '23514';
  end if;
  insert into public.drives (organization_id, series_id, name, organizer_id, starts_on, ends_on, status, created_by)
  values (org, d.series_id, coalesce(nullif(trim(new_name), ''), d.name), d.organizer_id, new_starts, new_ends, 'planned', auth.uid())
  returning id into new_id;
  insert into public.drive_locations (drive_id, location_id, organization_id)
    select new_id, location_id, org from public.drive_locations where drive_id = source;
  insert into public.drive_targets (organization_id, drive_id, category_id, item_id, quantity, unit)
    select org, new_id, category_id, item_id, quantity, unit from public.drive_targets where drive_id = source;
  return new_id;
end;
$$;

-- Closing a drive suggests two follow-ups, once: a thank-you, and next year's drive.
-- They are suggestions inside the app; nothing is sent to anyone.
create or replace function public.close_drive(org uuid, target_drive uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  d public.drives%rowtype;
  who text;
  made int := 0;
  n int;
begin
  perform app.require_member(org, array['admin', 'staff']);
  select * into d from public.drives where id = target_drive and organization_id = org;
  if not found then
    raise exception 'Unknown drive' using errcode = '23514';
  end if;
  update public.drives set status = 'closed', ends_on = coalesce(ends_on, current_date) where id = d.id;

  select name into who from public.parties where id = d.organizer_id;

  if d.organizer_id is not null and not exists (
       select 1 from public.follow_ups where drive_id = d.id and origin = 'suggested' and body like 'Thank %') then
    insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, origin, created_by)
    values (org, d.organizer_id, d.id, current_date + 3, format('Thank %s for %s', who, d.name), 'suggested', auth.uid());
    get diagnostics n = row_count;
    made := made + n;
  end if;

  if not exists (
       select 1 from public.follow_ups where drive_id = d.id and origin = 'suggested' and body like 'Plan next year%') then
    insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, origin, created_by)
    values (org, d.organizer_id, d.id, (coalesce(d.ends_on, current_date) + interval '11 months')::date,
            format('Plan next year''s %s%s', d.name, case when who is not null then ' with ' || who else '' end),
            'suggested', auth.uid());
    get diagnostics n = row_count;
    made := made + n;
  end if;

  return jsonb_build_object('closed', true, 'follow_ups_created', made);
end;
$$;

revoke all on function
  public.post_receive(uuid, uuid, jsonb, uuid, text, text, uuid, uuid, boolean),
  public.find_or_create_party(uuid, text, text),
  public.duplicate_drive(uuid, uuid, text, date, date),
  public.close_drive(uuid, uuid)
  from public, anon;
grant execute on function
  public.post_receive(uuid, uuid, jsonb, uuid, text, text, uuid, uuid, boolean),
  public.find_or_create_party(uuid, text, text),
  public.duplicate_drive(uuid, uuid, text, date, date),
  public.close_drive(uuid, uuid)
  to authenticated;

revoke all on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
