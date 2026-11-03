-- Pilot feedback round 5:
--   1. Drive goals can follow an item or category with no amount at all.
--   2. A place can have a picture or floor plan, with named areas marked on it, and an item's
--      "where to find it" can point at one of those areas.

-- ---------------------------------------------------------------------------
-- 1. Goals without an amount
-- ---------------------------------------------------------------------------

alter table public.drive_targets alter column quantity drop not null;
alter table public.drive_targets alter column unit drop not null;
alter table public.drive_targets add constraint drive_targets_amount_needs_unit
  check (quantity is null or unit is not null);

-- ---------------------------------------------------------------------------
-- 2. Maps
-- A map is any picture (a floor plan, a photo of a closet). It is stored with the place as a
-- compressed data URL, so no file storage has to be set up. Areas are boxes on the picture,
-- stored as percentages so they stay put at any size.
-- ---------------------------------------------------------------------------

alter table public.locations add column map_image text
  check (map_image is null or char_length(map_image) <= 2500000);

create table public.location_areas (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id     uuid not null references public.locations (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  x               numeric not null check (x >= 0 and x <= 100),
  y               numeric not null check (y >= 0 and y <= 100),
  w               numeric not null check (w > 0 and w <= 100),
  h               numeric not null check (h > 0 and h <= 100),
  created_at      timestamptz not null default now(),
  archived_at     timestamptz
);
create index location_areas_location_idx on public.location_areas (location_id);

alter table public.location_areas enable row level security;

create policy location_areas_select on public.location_areas for select to authenticated
  using (app.is_member(organization_id) and app.can_see_location(location_id));
create policy location_areas_insert on public.location_areas for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy location_areas_update on public.location_areas for update to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy location_areas_delete on public.location_areas for delete to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']));

revoke all on public.location_areas from anon, authenticated;
grant select, insert, update, delete on public.location_areas to authenticated;

create trigger audit_location_areas after insert or update or delete on public.location_areas
  for each row execute function app.audit_change();

-- A "where to find it" note can point at an area on the map.
alter table public.observations add column area_id uuid references public.location_areas (id);

create or replace function public.post_observation(org uuid, request_id uuid, observations jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o jsonb;
  it public.items%rowtype;
  k text;
  lvl text;
  loc uuid;
  note_text text;
  area uuid;
  area_name text;
  recorded int := 0;
  n int;
begin
  perform app.require_member(org);
  if jsonb_typeof(observations) is distinct from 'array' or jsonb_array_length(observations) = 0 then
    raise exception 'Add at least one observation' using errcode = '23514';
  end if;

  for o in select * from jsonb_array_elements(observations) loop
    select * into it from public.items
    where id = nullif(o ->> 'item_id', '')::uuid and organization_id = org and archived_at is null;
    if not found then
      raise exception 'Unknown item' using errcode = '23514';
    end if;
    k := o ->> 'kind';
    loc := nullif(o ->> 'location_id', '')::uuid;
    perform app.check_stock_location(org, loc, false);
    lvl := null;
    note_text := null;
    area := null;

    if k = 'level' then
      lvl := o ->> 'level';
      if lvl is null or lvl not in ('unknown', 'out', 'low', 'okay', 'plenty') then
        raise exception 'Choose Unknown, Out, Low, Okay or Plenty for %', it.name using errcode = '23514';
      end if;
    elsif k = 'where' then
      note_text := nullif(trim(o ->> 'note'), '');
      area := nullif(o ->> 'area_id', '')::uuid;
      if area is not null then
        select name into area_name from public.location_areas
        where id = area and organization_id = org and location_id = loc and archived_at is null;
        if not found then
          raise exception 'Unknown area' using errcode = '23514';
        end if;
        -- The area's name is the note when nothing more is said
        note_text := case when note_text is null then area_name else area_name || ': ' || note_text end;
      end if;
      if note_text is null then
        raise exception 'Say where % can be found', it.name using errcode = '23514';
      end if;
    else
      raise exception 'Unknown observation kind' using errcode = '23514';
    end if;

    insert into public.observations
      (organization_id, item_id, location_id, kind, level, note, area_id, observed_at, observed_by, source, client_request_id)
    values (org, it.id, loc, k, lvl, note_text, area, clock_timestamp(), auth.uid(), nullif(o ->> 'source', ''), request_id)
    on conflict do nothing;
    get diagnostics n = row_count;
    recorded := recorded + n;
  end loop;

  return jsonb_build_object('recorded', recorded, 'duplicate', recorded = 0);
end;
$$;

revoke all on function public.post_observation(uuid, uuid, jsonb) from public, anon;
grant execute on function public.post_observation(uuid, uuid, jsonb) to authenticated;

drop view if exists public.location_notes;
create view public.location_notes with (security_invoker = true) as
select distinct on (o.item_id, o.location_id)
       o.organization_id, o.item_id, o.location_id, o.note, o.area_id, o.observed_at, o.observed_by
from public.observations o
where o.kind = 'where' and o.item_id is not null
order by o.item_id, o.location_id, o.observed_at desc;

revoke all on public.location_notes from anon, authenticated;
grant select on public.location_notes to authenticated;
