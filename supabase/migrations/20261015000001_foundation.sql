-- Squirrels & Seeds: Phase 0 foundation
-- Tenancy, roles, reference data, the append-only ledger tables, and row-level security.
-- Every table carries organization_id. Clients never write transactions, lines,
-- movements or observations directly; Phase 1 adds the posting functions.

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Tenancy and roles
-- ---------------------------------------------------------------------------

create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id)
);

create table public.memberships (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  user_id               uuid not null references auth.users (id) on delete cascade,
  role                  text not null check (role in ('admin', 'staff', 'volunteer', 'station')),
  display_name          text,
  -- null means every location the role may see; otherwise only these
  allowed_location_ids  uuid[],
  created_at            timestamptz not null default now(),
  revoked_at            timestamptz,
  unique (organization_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id) where revoked_at is null;

create table public.org_settings (
  organization_id       uuid primary key references public.organizations (id) on delete cascade,
  enabled_capabilities  text[] not null default array['stock']
    check (enabled_capabilities <@ array['stock', 'needs', 'drives', 'supporters', 'value', 'kits']),
  recheck_days_default  int not null default 30 check (recheck_days_default > 0),
  checkout_policy       text not null default 'warn' check (checkout_policy in ('warn', 'block')),
  give_out_label        text not null default 'Give out',
  recipient_noun        text not null default 'family',
  home_cards            text[] not null default array['actions', 'attention', 'activity'],
  currency              text not null default 'CAD',
  updated_at            timestamptz not null default now(),
  updated_by            uuid references auth.users (id)
);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies do not recurse into memberships)
-- ---------------------------------------------------------------------------

create or replace function app.is_member(org uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org and m.user_id = auth.uid() and m.revoked_at is null
  );
$$;

create or replace function app.role_in(org uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select m.role from public.memberships m
  where m.organization_id = org and m.user_id = auth.uid() and m.revoked_at is null;
$$;

create or replace function app.has_role(org uuid, roles text[])
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(app.role_in(org) = any (roles), false);
$$;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------

create table public.locations (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  parent_id            uuid references public.locations (id),
  name                 text not null check (length(trim(name)) > 0),
  holds_stock          boolean not null default true,
  is_collection_point  boolean not null default false,
  distributable        boolean not null default true,
  visibility           text not null default 'all' check (visibility in ('all', 'restricted')),
  created_at           timestamptz not null default now(),
  archived_at          timestamptz
);
create index locations_org_idx on public.locations (organization_id);

-- A restricted location is visible to admins and to members whose allowed list names it.
create or replace function app.can_see_location(loc uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.locations l
    join public.memberships m
      on m.organization_id = l.organization_id and m.user_id = auth.uid() and m.revoked_at is null
    where l.id = loc
      and (
        m.role = 'admin'
        or (l.visibility = 'all' and (m.allowed_location_ids is null or l.id = any (m.allowed_location_ids)))
        or (l.visibility = 'restricted' and l.id = any (coalesce(m.allowed_location_ids, '{}')))
      )
  );
$$;

create table public.categories (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  name              text not null check (length(trim(name)) > 0),
  default_mode      text not null default 'exact'
    check (default_mode in ('not_tracked', 'location_only', 'approximate', 'exact')),
  default_unit      text,
  recheck_days      int check (recheck_days is null or recheck_days > 0),
  attribute_names   text[] not null default '{}',
  created_at        timestamptz not null default now(),
  archived_at       timestamptz,
  unique (organization_id, name)
);

create table public.items (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  category_id       uuid not null references public.categories (id),
  name              text not null check (length(trim(name)) > 0),
  attributes        jsonb not null default '{}',
  unit              text not null check (length(trim(unit)) > 0),
  mode_override     text check (mode_override in ('not_tracked', 'location_only', 'approximate', 'exact')),
  is_kit            boolean not null default false,
  minimum           numeric check (minimum is null or minimum >= 0),
  target            numeric check (target is null or target >= 0),
  created_at        timestamptz not null default now(),
  archived_at       timestamptz
);
create index items_org_idx on public.items (organization_id);

create table public.parties (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  name              text not null check (length(trim(name)) > 0),
  type              text not null default 'donor' check (type in ('donor', 'organizer', 'partner')),
  tags              text[] not null default '{}',
  external_ref      text,
  created_at        timestamptz not null default now()
);
create index parties_org_idx on public.parties (organization_id);

-- Contact details live apart so they can be restricted to staff and admins.
create table public.party_contacts (
  party_id          uuid primary key references public.parties (id) on delete cascade,
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  email             text,
  phone             text,
  address           text,
  notes             text
);

-- ---------------------------------------------------------------------------
-- Events: transactions, lines, the ledger, and observations
-- ---------------------------------------------------------------------------

create table public.transactions (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  kind               text not null check (kind in ('receive', 'give', 'move', 'count', 'correct', 'assemble')),
  occurred_at        timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  created_by         uuid references auth.users (id),
  client_request_id  uuid not null,
  reverses_id        uuid references public.transactions (id),
  party_id           uuid references public.parties (id),
  reference          text,
  note               text,
  unique (organization_id, client_request_id)
);
create index transactions_org_time_idx on public.transactions (organization_id, occurred_at desc);
create unique index transactions_one_reversal_idx on public.transactions (reverses_id) where reverses_id is not null;

create table public.transaction_lines (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  transaction_id        uuid not null references public.transactions (id) on delete cascade,
  item_id               uuid references public.items (id),
  category_id           uuid references public.categories (id),
  description           text,
  quantity              numeric check (quantity is null or quantity >= 0),
  unit                  text,
  effect                text not null check (effect in ('ledger', 'observation', 'note', 'history')),
  mode_at_posting       text check (mode_at_posting in ('not_tracked', 'location_only', 'approximate', 'exact')),
  from_location_id      uuid references public.locations (id),
  to_location_id        uuid references public.locations (id),
  unsorted              boolean not null default false,
  override_reason       text,
  expected_quantity     numeric,
  -- estimated value, receipts only (enforced by trigger below)
  value_status          text check (value_status in ('unvalued', 'unknown', 'estimated')),
  value_amount          numeric check (value_amount is null or value_amount >= 0),
  value_currency        text,
  value_method          text check (value_method in ('donor_estimate', 'staff_estimate', 'replacement_cost', 'other')),
  value_source          text,
  value_estimated_on    date,
  value_note            text,
  -- a line must say what it is: an item, a category, or free words
  check (item_id is not null or category_id is not null or length(trim(coalesce(description, ''))) > 0),
  -- a quantity is never stored without its unit
  check (quantity is null or unit is not null),
  -- a ledger effect needs an item and a quantity
  check (effect <> 'ledger' or (item_id is not null and quantity is not null))
);
create index transaction_lines_txn_idx on public.transaction_lines (transaction_id);
create index transaction_lines_item_idx on public.transaction_lines (item_id);

-- The append-only ledger. Rows are inserted by posting functions and never changed.
create table public.movements (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  transaction_line_id  uuid not null references public.transaction_lines (id),
  item_id              uuid not null references public.items (id),
  location_id          uuid not null references public.locations (id),
  quantity_delta       numeric not null check (quantity_delta <> 0),
  unit                 text not null,
  created_at           timestamptz not null default now(),
  created_by           uuid references auth.users (id)
);
create index movements_position_idx on public.movements (item_id, location_id);

create table public.observations (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  item_id           uuid references public.items (id),
  category_id       uuid references public.categories (id),
  location_id       uuid not null references public.locations (id),
  kind              text not null check (kind in ('level', 'where')),
  level             text check (level in ('unknown', 'out', 'low', 'okay', 'plenty')),
  note              text,
  observed_at       timestamptz not null default now(),
  observed_by       uuid references auth.users (id),
  source            text,
  check (item_id is not null or category_id is not null),
  check (kind <> 'level' or level is not null),
  check (kind <> 'where' or length(trim(coalesce(note, ''))) > 0)
);
create index observations_lookup_idx on public.observations (organization_id, item_id, location_id, observed_at desc);

-- ---------------------------------------------------------------------------
-- Invariants enforced in the database
-- ---------------------------------------------------------------------------

-- Ledger and observations are insert-only, for every role including the service role.
create or replace function app.reject_change()
returns trigger
language plpgsql
as $$
begin
  raise exception '% is append-only: % is not allowed. Post a correcting transaction instead.',
    tg_table_name, tg_op using errcode = 'restrict_violation';
end;
$$;

create trigger movements_append_only
  before update or delete on public.movements
  for each row execute function app.reject_change();
create trigger observations_append_only
  before update or delete on public.observations
  for each row execute function app.reject_change();
create trigger transaction_lines_append_only
  before update or delete on public.transaction_lines
  for each row execute function app.reject_change();
create trigger transactions_append_only
  before update or delete on public.transactions
  for each row execute function app.reject_change();

-- A quantity keeps the unit of its item; units are never mixed or converted.
-- Value fields exist only on receipt lines.
create or replace function app.check_line()
returns trigger
language plpgsql
as $$
declare
  item_unit text;
  txn_kind  text;
begin
  if new.item_id is not null and new.quantity is not null then
    select unit into item_unit from public.items where id = new.item_id;
    if new.unit is distinct from item_unit then
      raise exception 'Unit % does not match the item unit %', new.unit, item_unit
        using errcode = 'check_violation';
    end if;
  end if;

  select kind into txn_kind from public.transactions where id = new.transaction_id;
  if txn_kind <> 'receive' and (
       new.value_status is not null or new.value_amount is not null or new.value_method is not null
     ) then
    raise exception 'Estimated value can only be recorded on a receipt line'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger transaction_lines_check
  before insert on public.transaction_lines
  for each row execute function app.check_line();

-- Rows must belong to the same organization as the rows they reference.
create or replace function app.check_movement_org()
returns trigger
language plpgsql
as $$
begin
  if not exists (select 1 from public.items i where i.id = new.item_id and i.organization_id = new.organization_id)
     or not exists (select 1 from public.locations l where l.id = new.location_id and l.organization_id = new.organization_id)
     or not exists (select 1 from public.transaction_lines t where t.id = new.transaction_line_id and t.organization_id = new.organization_id)
  then
    raise exception 'Movement references a row from another organization'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger movements_check_org
  before insert on public.movements
  for each row execute function app.check_movement_org();

-- ---------------------------------------------------------------------------
-- Audit log for reference-data changes
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id               bigint generated always as identity primary key,
  organization_id  uuid,
  table_name       text not null,
  row_id           text,
  action           text not null,
  changed_by       uuid,
  changed_at       timestamptz not null default now(),
  old_row          jsonb,
  new_row          jsonb
);
create index audit_log_org_idx on public.audit_log (organization_id, changed_at desc);

create or replace function app.audit_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_log (organization_id, table_name, row_id, action, changed_by, old_row, new_row)
  values (
    nullif(rec ->> 'organization_id', '')::uuid,
    tg_table_name,
    coalesce(rec ->> 'id', rec ->> 'party_id', rec ->> 'organization_id'),
    tg_op,
    auth.uid(),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger audit_memberships after insert or update or delete on public.memberships
  for each row execute function app.audit_change();
create trigger audit_org_settings after insert or update or delete on public.org_settings
  for each row execute function app.audit_change();
create trigger audit_locations after insert or update or delete on public.locations
  for each row execute function app.audit_change();
create trigger audit_categories after insert or update or delete on public.categories
  for each row execute function app.audit_change();
create trigger audit_items after insert or update or delete on public.items
  for each row execute function app.audit_change();
create trigger audit_parties after insert or update or delete on public.parties
  for each row execute function app.audit_change();
create trigger audit_party_contacts after insert or update or delete on public.party_contacts
  for each row execute function app.audit_change();

-- ---------------------------------------------------------------------------
-- Creating an organization (the one write a new user can start from)
-- ---------------------------------------------------------------------------

create or replace function public.create_organization(org_name text, admin_name text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_org uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = 'insufficient_privilege';
  end if;
  insert into public.organizations (name, created_by) values (org_name, auth.uid())
    returning id into new_org;
  insert into public.memberships (organization_id, user_id, role, display_name)
    values (new_org, auth.uid(), 'admin', admin_name);
  insert into public.org_settings (organization_id, updated_by) values (new_org, auth.uid());
  return new_org;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.organizations      enable row level security;
alter table public.memberships        enable row level security;
alter table public.org_settings       enable row level security;
alter table public.locations          enable row level security;
alter table public.categories         enable row level security;
alter table public.items              enable row level security;
alter table public.parties            enable row level security;
alter table public.party_contacts     enable row level security;
alter table public.transactions       enable row level security;
alter table public.transaction_lines  enable row level security;
alter table public.movements          enable row level security;
alter table public.observations       enable row level security;
alter table public.audit_log          enable row level security;

-- organizations: members read; admins rename. Creation goes through create_organization().
create policy org_select on public.organizations for select to authenticated
  using (app.is_member(id));
create policy org_update on public.organizations for update to authenticated
  using (app.has_role(id, array['admin'])) with check (app.has_role(id, array['admin']));

-- memberships: everyone sees the roster of their own organization; admins manage it.
create policy memberships_select on public.memberships for select to authenticated
  using (app.is_member(organization_id));
create policy memberships_admin_write on public.memberships for all to authenticated
  using (app.has_role(organization_id, array['admin']))
  with check (app.has_role(organization_id, array['admin']));

create policy settings_select on public.org_settings for select to authenticated
  using (app.is_member(organization_id));
create policy settings_update on public.org_settings for update to authenticated
  using (app.has_role(organization_id, array['admin']))
  with check (app.has_role(organization_id, array['admin']));

-- locations: restricted ones are hidden from members without access.
create policy locations_select on public.locations for select to authenticated
  using (app.can_see_location(id));
-- Separate per-command policies: a FOR ALL policy would also grant SELECT and
-- defeat the visibility rule above for staff who lack access to a restricted site.
create policy locations_insert on public.locations for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy locations_update on public.locations for update to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']) and app.can_see_location(id))
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy locations_delete on public.locations for delete to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']) and app.can_see_location(id));

create policy categories_select on public.categories for select to authenticated
  using (app.is_member(organization_id));
create policy categories_write on public.categories for all to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));

create policy items_select on public.items for select to authenticated
  using (app.is_member(organization_id));
create policy items_write on public.items for all to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));

create policy parties_select on public.parties for select to authenticated
  using (app.is_member(organization_id));
create policy parties_write on public.parties for all to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));

-- Contact details: staff and admins only.
create policy party_contacts_all on public.party_contacts for all to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));

-- Events: members read; nobody writes directly (Phase 1 posting functions will).
create policy transactions_select on public.transactions for select to authenticated
  using (app.is_member(organization_id));

create policy transaction_lines_select on public.transaction_lines for select to authenticated
  using (
    app.is_member(organization_id)
    and (from_location_id is null or app.can_see_location(from_location_id))
    and (to_location_id is null or app.can_see_location(to_location_id))
  );

create policy movements_select on public.movements for select to authenticated
  using (app.is_member(organization_id) and app.can_see_location(location_id));

create policy observations_select on public.observations for select to authenticated
  using (app.is_member(organization_id) and app.can_see_location(location_id));

create policy audit_log_select on public.audit_log for select to authenticated
  using (organization_id is not null and app.has_role(organization_id, array['admin']));

-- ---------------------------------------------------------------------------
-- Privileges: nothing for anonymous visitors; read-only on events and audit.
-- ---------------------------------------------------------------------------

-- Supabase grants every new table to anon and authenticated by default; start from nothing.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon;
grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;

grant select, insert, update, delete on
  public.memberships, public.locations, public.categories, public.items,
  public.parties, public.party_contacts
  to authenticated;
grant select, update on public.organizations, public.org_settings to authenticated;
grant select on
  public.transactions, public.transaction_lines, public.movements,
  public.observations, public.audit_log
  to authenticated;

revoke all on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;
