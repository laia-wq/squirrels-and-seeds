-- Staff and admins now have the same access, so there is one role for both: admin.
-- Existing staff become admins, and anything that still tries to save "staff" is saved as "admin".

update public.memberships set role = 'admin' where role = 'staff';
update public.invitations set role = 'admin' where role = 'staff';

create or replace function app.staff_is_admin()
returns trigger
language plpgsql
as $$
begin
  if new.role = 'staff' then
    new.role := 'admin';
  end if;
  return new;
end;
$$;

drop trigger if exists bb_staff_is_admin on public.memberships;
create trigger bb_staff_is_admin before insert or update of role on public.memberships
  for each row execute function app.staff_is_admin();

drop trigger if exists bb_staff_is_admin on public.invitations;
create trigger bb_staff_is_admin before insert or update of role on public.invitations
  for each row execute function app.staff_is_admin();
