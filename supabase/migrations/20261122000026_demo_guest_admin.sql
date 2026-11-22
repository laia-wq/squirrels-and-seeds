-- Visitors of the public example see everything an administrator sees (including Settings), still without being able to change anything:
-- every write by a read-only guest is already refused by the aa_block_demo_writes triggers.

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
    values (org, auth.uid(), 'admin', null, true)
    on conflict (organization_id, user_id) do update set revoked_at = null, read_only = true, role = 'admin';
  end if;
  return org;
end;
$$;

revoke all on function public.join_demo() from public, anon;
grant execute on function public.join_demo() to authenticated;

-- Guests who already joined become administrators of the example too (they are all read-only).
update public.memberships m set role = 'admin'
 where m.read_only and m.role <> 'admin'
   and exists (select 1 from public.organizations o where o.id = m.organization_id and o.demo_public);
