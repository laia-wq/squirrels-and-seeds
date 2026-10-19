-- Squirrels & Seeds: team access for a real pilot
--   * Invitations: an admin invites an email address with a role. The person signs in
--     with that email (a magic link proves they control it) and is added automatically.
--   * Stations: a shared tablet gets its own restricted, revocable identity from a
--     one-time setup code. There is no shared password.
--   * A guard so an organization can never be left without an admin.
--   * A "who is helping" label stamped on entries made at a shared tablet.

-- ---------------------------------------------------------------------------
-- Members carry their email so admins can recognise them
-- ---------------------------------------------------------------------------

alter table public.memberships add column email text;
update public.memberships m set email = lower(u.email) from auth.users u where u.id = m.user_id;

-- Signed-in-but-anonymous sessions (shared tablets) must never create organizations.
create or replace function public.create_organization(org_name text, admin_name text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_org uuid;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with an email address first' using errcode = 'insufficient_privilege';
  end if;
  insert into public.organizations (name, created_by) values (org_name, auth.uid())
    returning id into new_org;
  insert into public.memberships (organization_id, user_id, role, display_name, email)
    values (new_org, auth.uid(), 'admin', admin_name, lower(auth.jwt() ->> 'email'));
  insert into public.org_settings (organization_id, updated_by) values (new_org, auth.uid());
  return new_org;
end;
$$;

-- An organization must always keep at least one active admin.
create or replace function app.protect_last_admin()
returns trigger
language plpgsql
as $$
begin
  -- When a whole organization is being erased its memberships go with it.
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old;
  end if;
  if old.role = 'admin' and old.revoked_at is null
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.revoked_at is not null) then
    if not exists (
      select 1 from public.memberships m
      where m.organization_id = old.organization_id and m.id <> old.id and m.role = 'admin' and m.revoked_at is null
    ) then
      raise exception 'There must be at least one admin. Make someone else an admin first.'
        using errcode = '23514';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_protect_last_admin
  before update or delete on public.memberships
  for each row execute function app.protect_last_admin();

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------

create table public.invitations (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  email                 text not null check (email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role                  text not null check (role in ('admin', 'staff', 'volunteer')),
  display_name          text,
  allowed_location_ids  uuid[],
  status                text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_by            uuid references auth.users (id),
  created_at            timestamptz not null default now(),
  expires_at            timestamptz not null default now() + interval '14 days',
  accepted_by           uuid references auth.users (id),
  accepted_at           timestamptz
);
create unique index invitations_pending_idx on public.invitations (organization_id, email) where status = 'pending';

alter table public.invitations enable row level security;
create policy invitations_admin on public.invitations for all to authenticated
  using (app.has_role(organization_id, array['admin']))
  with check (app.has_role(organization_id, array['admin']));
create trigger audit_invitations after insert or update or delete on public.invitations
  for each row execute function app.audit_change();
revoke all on public.invitations from anon, authenticated;
grant select, update on public.invitations to authenticated;

create or replace function public.invite_member(
  org uuid, invitee_email text, invitee_role text, invitee_name text default null, locations uuid[] default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  addr text := lower(trim(invitee_email));
  inv uuid;
begin
  perform app.require_member(org, array['admin']);
  if addr !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'That does not look like an email address' using errcode = '23514';
  end if;
  if invitee_role not in ('admin', 'staff', 'volunteer') then
    raise exception 'Choose admin, staff or volunteer' using errcode = '23514';
  end if;
  if exists (select 1 from public.memberships where organization_id = org and email = addr and revoked_at is null) then
    raise exception '% is already on the team', addr using errcode = '23514';
  end if;
  if locations is not null and exists (
       select 1 from unnest(locations) l where not exists (select 1 from public.locations x where x.id = l and x.organization_id = org)) then
    raise exception 'Unknown location' using errcode = '23514';
  end if;

  insert into public.invitations (organization_id, email, role, display_name, allowed_location_ids, created_by)
  values (org, addr, invitee_role, nullif(trim(invitee_name), ''), locations, auth.uid())
  on conflict (organization_id, email) where status = 'pending'
  do update set role = excluded.role, display_name = excluded.display_name,
                allowed_location_ids = excluded.allowed_location_ids,
                expires_at = now() + interval '14 days', created_by = auth.uid()
  returning id into inv;
  return inv;
end;
$$;

-- Called after every sign-in. Joins the person to any organization that invited their
-- (verified) email. Anonymous sessions have no email and are never matched.
create or replace function public.accept_invitations()
returns int
language plpgsql security definer set search_path = public
as $$
declare
  addr text := lower(auth.jwt() ->> 'email');
  inv public.invitations%rowtype;
  joined int := 0;
begin
  if auth.uid() is null or addr is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return 0;
  end if;
  for inv in
    select * from public.invitations
    where email = addr and status = 'pending' and expires_at > now()
    for update
  loop
    insert into public.memberships (organization_id, user_id, role, display_name, allowed_location_ids, email)
    values (inv.organization_id, auth.uid(), inv.role, inv.display_name, inv.allowed_location_ids, addr)
    on conflict (organization_id, user_id) do update
      set role = excluded.role, revoked_at = null,
          display_name = coalesce(excluded.display_name, public.memberships.display_name),
          allowed_location_ids = excluded.allowed_location_ids, email = excluded.email;
    update public.invitations set status = 'accepted', accepted_by = auth.uid(), accepted_at = now() where id = inv.id;
    joined := joined + 1;
  end loop;
  return joined;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stations (shared tablets)
-- ---------------------------------------------------------------------------

create table public.stations (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  name                  text not null check (length(trim(name)) > 0),
  code_hash             text,
  code_expires_at       timestamptz,
  user_id               uuid references auth.users (id),
  allowed_location_ids  uuid[],
  created_by            uuid references auth.users (id),
  created_at            timestamptz not null default now(),
  redeemed_at           timestamptz,
  revoked_at            timestamptz
);

alter table public.stations enable row level security;
create policy stations_admin_select on public.stations for select to authenticated
  using (app.has_role(organization_id, array['admin']));
create trigger audit_stations after insert or update or delete on public.stations
  for each row execute function app.audit_change();
revoke all on public.stations from anon, authenticated;
grant select on public.stations to authenticated;

-- The plain code is shown once and only its hash is stored.
create or replace function public.create_station(org uuid, station_name text, locations uuid[] default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  raw text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  shown text := substr(raw, 1, 4) || '-' || substr(raw, 5, 4) || '-' || substr(raw, 9, 4);
  sid uuid;
begin
  perform app.require_member(org, array['admin']);
  if nullif(trim(station_name), '') is null then
    raise exception 'Give the tablet a name' using errcode = '23514';
  end if;
  if locations is not null and exists (
       select 1 from unnest(locations) l where not exists (select 1 from public.locations x where x.id = l and x.organization_id = org)) then
    raise exception 'Unknown location' using errcode = '23514';
  end if;
  insert into public.stations (organization_id, name, code_hash, code_expires_at, allowed_location_ids, created_by)
  values (org, trim(station_name), encode(sha256(convert_to(raw, 'UTF8')), 'hex'), now() + interval '24 hours', locations, auth.uid())
  returning id into sid;
  return jsonb_build_object('station_id', sid, 'code', shown);
end;
$$;

-- The tablet signs in anonymously, then trades the code for a restricted membership.
create or replace function public.redeem_station_code(code text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  raw text := lower(regexp_replace(coalesce(code, ''), '[^0-9a-fA-F]', '', 'g'));
  st public.stations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Station codes are for shared tablets, not personal accounts' using errcode = '42501';
  end if;
  select * into st from public.stations
  where code_hash = encode(sha256(convert_to(raw, 'UTF8')), 'hex')
    and user_id is null and revoked_at is null and code_expires_at > now()
  for update;
  if not found then
    raise exception 'That code is not valid or has expired' using errcode = '23514';
  end if;
  insert into public.memberships (organization_id, user_id, role, display_name, allowed_location_ids)
  values (st.organization_id, auth.uid(), 'station', st.name, st.allowed_location_ids)
  on conflict (organization_id, user_id) do update set role = 'station', revoked_at = null,
    display_name = excluded.display_name, allowed_location_ids = excluded.allowed_location_ids;
  update public.stations set user_id = auth.uid(), redeemed_at = now(), code_hash = null, code_expires_at = null
  where id = st.id;
  return jsonb_build_object('organization_id', st.organization_id);
end;
$$;

create or replace function public.revoke_station(org uuid, target_station uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  st public.stations%rowtype;
begin
  perform app.require_member(org, array['admin']);
  select * into st from public.stations where id = target_station and organization_id = org;
  if not found then
    raise exception 'Unknown tablet' using errcode = '23514';
  end if;
  update public.stations set revoked_at = now(), code_hash = null, code_expires_at = null where id = st.id;
  if st.user_id is not null then
    update public.memberships set revoked_at = now()
    where organization_id = org and user_id = st.user_id and revoked_at is null;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- "Who is helping?" label. The app sends the name (base64) in a request header;
-- it is a label for the history, not proof of identity.
-- ---------------------------------------------------------------------------

alter table public.transactions add column helper_name text;
alter table public.observations add column helper_name text;

create or replace function app.stamp_helper()
returns trigger
language plpgsql
as $$
declare
  h text;
begin
  begin
    h := convert_from(decode(current_setting('request.headers', true)::json ->> 'x-helper-b64', 'base64'), 'UTF8');
  exception when others then
    h := null;
  end;
  if h is not null then
    h := nullif(trim(left(regexp_replace(h, '[[:cntrl:]]', '', 'g'), 60)), '');
  end if;
  new.helper_name := h;
  return new;
end;
$$;

create trigger transactions_stamp_helper before insert on public.transactions
  for each row execute function app.stamp_helper();
create trigger observations_stamp_helper before insert on public.observations
  for each row execute function app.stamp_helper();

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function
  public.invite_member(uuid, text, text, text, uuid[]),
  public.accept_invitations(),
  public.create_station(uuid, text, uuid[]),
  public.redeem_station_code(text),
  public.revoke_station(uuid, uuid)
  from public, anon;
grant execute on function
  public.invite_member(uuid, text, text, text, uuid[]),
  public.accept_invitations(),
  public.create_station(uuid, text, uuid[]),
  public.redeem_station_code(text),
  public.revoke_station(uuid, uuid)
  to authenticated;

revoke all on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
