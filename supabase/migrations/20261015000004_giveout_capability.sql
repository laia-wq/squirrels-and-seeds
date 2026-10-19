-- Giving things out is its own switch, so an organization that only wants to find
-- supplies or record donations does not see a "Give out" screen it will never use.

alter table public.org_settings drop constraint if exists org_settings_enabled_capabilities_check;
alter table public.org_settings add constraint org_settings_enabled_capabilities_check
  check (enabled_capabilities <@ array['stock', 'giveout', 'needs', 'drives', 'supporters', 'value', 'kits']);

alter table public.org_settings alter column enabled_capabilities set default array['stock', 'giveout'];

-- Organizations that exist today already had the Give out screen.
update public.org_settings
set enabled_capabilities = enabled_capabilities || array['giveout']
where 'stock' = any (enabled_capabilities) and not ('giveout' = any (enabled_capabilities));
