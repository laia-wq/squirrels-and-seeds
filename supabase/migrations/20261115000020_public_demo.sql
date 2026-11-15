-- A public, read-only demo that anyone can open without signing in.
--  1. organizations.demo_public marks the one organization that visitors may look around in.
--  2. memberships.read_only marks a guest: they see everything staff see, and can change nothing.
--  3. join_demo() lets an anonymous visitor (no email, no password) become a read-only guest of that organization.
--  4. A guard on every organization table refuses any change made by a read-only guest, whether it comes from a
--     direct write or from one of the posting functions.

alter table public.organizations add column if not exists demo_public boolean not null default false;
alter table public.memberships add column if not exists read_only boolean not null default false;

-- ---------------------------------------------------------------------------
-- Guard: guests cannot change anything
-- Work done by the database itself (no signed-in user) is never blocked, so seeding and maintenance still work.
-- ---------------------------------------------------------------------------
create or replace function app.block_demo_writes()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
  org uuid;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  org := case when tg_table_name = 'organizations' then (rec ->> 'id')::uuid else (rec ->> 'organization_id')::uuid end;
  if org is not null and exists (
       select 1 from public.memberships m
       where m.user_id = auth.uid() and m.organization_id = org and m.read_only and m.revoked_at is null) then
    raise exception 'This is a read-only demo, so nothing was saved.' using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables x
      on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'organization_id'
      and c.table_name not in ('audit_log', 'position_balances')
  loop
    execute format('drop trigger if exists aa_block_demo_writes on public.%I', t);
    execute format(
      'create trigger aa_block_demo_writes before insert or update or delete on public.%I for each row execute function app.block_demo_writes()', t);
  end loop;
  drop trigger if exists aa_block_demo_writes on public.organizations;
  create trigger aa_block_demo_writes before insert or update or delete on public.organizations
    for each row execute function app.block_demo_writes();
end $$;

-- ---------------------------------------------------------------------------
-- Joining the demo as a guest (anonymous visitors only)
-- ---------------------------------------------------------------------------
create or replace function public.join_demo()
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  org uuid;
begin
  if auth.uid() is null or not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'The demo opens for visitors who are not signed in' using errcode = '42501';
  end if;
  select id into org from public.organizations where demo_public order by created_at desc limit 1;
  if org is null then
    raise exception 'The demo is not available right now' using errcode = '23514';
  end if;
  -- Returning visitors already have their place; asking again must not trip the guard.
  if not exists (select 1 from public.memberships where organization_id = org and user_id = auth.uid() and revoked_at is null) then
    insert into public.memberships (organization_id, user_id, role, display_name, read_only)
    values (org, auth.uid(), 'staff', null, true)
    on conflict (organization_id, user_id) do update set revoked_at = null, read_only = true;
  end if;
  return org;
end;
$$;

revoke all on function public.join_demo() from public, anon;
grant execute on function public.join_demo() to authenticated;
