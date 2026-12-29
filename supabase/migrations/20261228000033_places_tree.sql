-- Map restructure: a place (a room) holds spots (a shelf, a table), and a spot can hold spots of its own (a bin on the shelf).
-- Every level can have a picture, for example a photo of the label. An item's "where to find it" note can choose to show
-- the picture that is already on the map, and an item can also have a picture of its own at a place.
--
-- Apply this BEFORE the app code that uses it is deployed. Until then the app keeps working: it reads the new columns
-- separately and ignores them when they are missing.

-- ---------------------------------------------------------------------------
-- 1. Spots inside spots, each with an optional picture
-- ---------------------------------------------------------------------------

alter table public.location_areas
  add column parent_id uuid references public.location_areas (id),
  add column image text check (image is null or char_length(image) <= 2500000),
  -- So the app can show a picture icon without downloading every picture
  add column has_image boolean generated always as (image is not null) stored;

-- A spot no longer has to be a box drawn on the place's picture, so the position is optional
alter table public.location_areas alter column x drop not null;
alter table public.location_areas alter column y drop not null;
alter table public.location_areas alter column w drop not null;
alter table public.location_areas alter column h drop not null;

create index location_areas_parent_idx on public.location_areas (parent_id);

-- A spot sits inside the same place as the spot above it, never inside itself, and not too deep
create or replace function app.check_area_tree()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  up_loc uuid;
  depth int;
  loops boolean;
begin
  if new.parent_id is null then
    return new;
  end if;
  select location_id into up_loc from public.location_areas where id = new.parent_id;
  if up_loc is distinct from new.location_id then
    raise exception 'A spot has to be in the same place as the spot above it' using errcode = '23514';
  end if;
  with recursive up as (
    select id, parent_id, 1 as d from public.location_areas where id = new.parent_id
    union all
    select a.id, a.parent_id, up.d + 1 from public.location_areas a join up on a.id = up.parent_id where up.d < 12
  )
  select coalesce(max(d), 0), coalesce(bool_or(id = new.id), false) into depth, loops from up;
  if loops then
    raise exception 'A spot cannot be inside itself' using errcode = '23514';
  end if;
  if depth >= 5 then
    raise exception 'Spots can go five levels deep' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger location_areas_tree before insert or update of parent_id, location_id on public.location_areas
  for each row execute function app.check_area_tree();

-- ---------------------------------------------------------------------------
-- 2. A place's own picture (already stored in map_image): a flag, so the picture is only downloaded when it is shown
-- ---------------------------------------------------------------------------

alter table public.locations add column has_map boolean generated always as (map_image is not null) stored;

-- ---------------------------------------------------------------------------
-- 3. An item's "where to find it" note can show the picture that is on the map
-- ---------------------------------------------------------------------------

alter table public.observations add column show_picture boolean not null default false;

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
  show_pic boolean;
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
    show_pic := false;

    if k = 'level' then
      lvl := o ->> 'level';
      if lvl is null or lvl not in ('unknown', 'out', 'low', 'okay', 'plenty') then
        raise exception 'Choose Unknown, Out, Low, Okay or Plenty for %', it.name using errcode = '23514';
      end if;
    elsif k = 'where' then
      note_text := nullif(trim(o ->> 'note'), '');
      area := nullif(o ->> 'area_id', '')::uuid;
      show_pic := coalesce((o ->> 'show_picture')::boolean, false);
      if area is not null then
        select name into area_name from public.location_areas
        where id = area and organization_id = org and location_id = loc and archived_at is null;
        if not found then
          raise exception 'Unknown area' using errcode = '23514';
        end if;
        -- The spot's name is the note when nothing more is said
        note_text := case when note_text is null then area_name else area_name || ': ' || note_text end;
      end if;
      if note_text is null then
        raise exception 'Say where % can be found', it.name using errcode = '23514';
      end if;
    else
      raise exception 'Unknown observation kind' using errcode = '23514';
    end if;

    insert into public.observations
      (organization_id, item_id, location_id, kind, level, note, area_id, show_picture, observed_at, observed_by, source, client_request_id)
    values (org, it.id, loc, k, lvl, note_text, area, show_pic, clock_timestamp(), auth.uid(), nullif(o ->> 'source', ''), request_id)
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
       o.organization_id, o.item_id, o.location_id, o.note, o.area_id, o.show_picture, o.observed_at, o.observed_by
from public.observations o
where o.kind = 'where' and o.item_id is not null
order by o.item_id, o.location_id, o.observed_at desc;

revoke all on public.location_notes from anon, authenticated;
grant select on public.location_notes to authenticated;

-- ---------------------------------------------------------------------------
-- 4. An item's own picture at a place (one per item and place), when the map's picture is not the right one
-- ---------------------------------------------------------------------------

create table public.item_photos (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  item_id         uuid not null references public.items (id) on delete cascade,
  location_id     uuid not null references public.locations (id) on delete cascade,
  image           text not null check (char_length(image) <= 2500000),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  primary key (item_id, location_id)
);

alter table public.item_photos enable row level security;

create policy item_photos_select on public.item_photos for select to authenticated
  using (app.is_member(organization_id) and app.can_see_location(location_id));

revoke all on public.item_photos from anon, authenticated;
grant select on public.item_photos to authenticated;

-- Anyone who can leave a note about where an item is can also add or remove its picture
create or replace function public.set_item_photo(org uuid, item uuid, loc uuid, picture text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform app.require_member(org);
  perform app.check_stock_location(org, loc, false);
  if not exists (select 1 from public.items where id = item and organization_id = org and archived_at is null) then
    raise exception 'Unknown item' using errcode = '23514';
  end if;
  if picture is null or picture = '' then
    delete from public.item_photos where item_id = item and location_id = loc and organization_id = org;
  else
    insert into public.item_photos (organization_id, item_id, location_id, image, updated_by)
    values (org, item, loc, picture, auth.uid())
    on conflict (item_id, location_id) do update set image = excluded.image, updated_at = now(), updated_by = auth.uid();
  end if;
end;
$$;

revoke all on function public.set_item_photo(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.set_item_photo(uuid, uuid, uuid, text) to authenticated;
