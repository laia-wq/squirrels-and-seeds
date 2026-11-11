-- Which details are asked for when a donation is received, and which are required.
-- Admins and staff choose, per detail: off, optional or required. Quantity and the place it is
-- kept are always needed, so they are not part of this.

alter table public.org_settings add column receive_fields jsonb not null default '{}'::jsonb;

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
    where e.key not in ('donor', 'level', 'where', 'minimum')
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

revoke all on function public.set_receive_fields(uuid, jsonb) from public, anon;
grant execute on function public.set_receive_fields(uuid, jsonb) to authenticated;
