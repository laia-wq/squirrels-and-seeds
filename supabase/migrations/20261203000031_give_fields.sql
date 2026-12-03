-- Who received what was given out. The give-out screen already keeps a short "reference" with each give-out. Some
-- organizations need to know who it went to (initials, a client number or a case number), others do not want to
-- record that at all. Admins and staff choose: off, asked but can be skipped, or required. It is never a full name.

alter table public.org_settings add column give_fields jsonb not null default '{}'::jsonb;

create or replace function public.set_give_fields(org uuid, fields jsonb)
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
    where e.key <> 'recipient' or e.value not in ('off', 'optional', 'required')
  ) then
    raise exception 'That setting is not valid' using errcode = '23514';
  end if;
  update public.org_settings
     set give_fields = fields, updated_at = now(), updated_by = auth.uid()
   where organization_id = org;
end;
$$;

revoke all on function public.set_give_fields(uuid, jsonb) from public, anon;
grant execute on function public.set_give_fields(uuid, jsonb) to authenticated;
