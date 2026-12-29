-- DEMO ONLY. Adds the newer Map to the private example organization "Family Support Storefront (demo)":
-- spots inside spots (a bin on a shelf), pictures of labels on spots, and a few items whose "where to find it" shows that picture.
-- Run once after supabase/migrations/20261228000033_places_tree.sql, and after docs/demo-storefront.sql (it adds to what that builds).
-- Safe to run again: spots that already exist are left alone.

create or replace function pg_temp.label_picture(big text, small text, tone text)
returns text language sql as $$
  select 'data:image/svg+xml;charset=utf-8,' || replace(replace(replace(replace(replace(replace(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#f5f1e6"/>'
    || '<rect x="14" y="14" width="372" height="232" rx="18" fill="' || tone || '" stroke="#1f3b2d" stroke-width="4"/>'
    || '<text x="200" y="128" text-anchor="middle" font-family="Georgia, serif" font-size="38" font-weight="700" fill="#1f3b2d">' || big || '</text>'
    || '<text x="200" y="176" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" fill="#3e5a4a">' || small || '</text></svg>',
    '%', '%25'), '<', '%3C'), '>', '%3E'), '#', '%23'), '"', '%22'), ',', '%2C');
$$;

do $$
declare
  o uuid;
  loc uuid;
  parent uuid;
  child uuid;
  rec record;
  uid uuid;
  uemail text;
begin
  select id into o from public.organizations where name = 'Family Support Storefront (demo)';
  if o is null then
    raise exception 'Run docs/demo-storefront.sql first';
  end if;
  -- Changes are made as the owner account. No membership is touched: the example organization's other members are read-only guests.
  uemail := 'laia.lehmanngimenez@gmail.com';
  select id into uid from auth.users where email = uemail;
  if uid is null then
    raise exception 'owner account not found';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);

  -- (place, spot it is inside, new spot, big label, small label, tone). Spots with no new spot just get a picture.
  for rec in select * from (values
    ('Baby room',     'Diapers by size', null,        'DIAPERS',    'By size',        '#e6efdc'),
    ('Baby room',     'Diapers by size', 'Size 3 bin', 'SIZE 3',     'Diapers',        '#dfe8d8'),
    ('Baby room',     'Diapers by size', 'Size 5 bin', 'SIZE 5',     'Diapers',        '#f3e2bf'),
    ('Baby room',     'Formula shelf',   null,        'FORMULA',    'Infant and toddler', '#e6efdc'),
    ('Pantry and fridge', 'Dry pantry',  null,        'DRY PANTRY', 'Cans and boxes', '#e6efdc'),
    ('Pantry and fridge', 'Dry pantry',  'Top shelf', 'TOP SHELF',  'Soups and sauces', '#f3e2bf'),
    ('Pantry and fridge', 'Dry pantry',  'Bottom shelf', 'BOTTOM SHELF', 'Heavy items', '#dfe8d8')
  ) v(place, under_spot, new_spot, big, small, tone) loop
    select id into loc from public.locations where organization_id = o and name = rec.place;
    continue when loc is null;
    select id into parent from public.location_areas
      where organization_id = o and location_id = loc and name = rec.under_spot and parent_id is null and archived_at is null;
    continue when parent is null;
    if rec.new_spot is null then
      child := parent;
    else
      select id into child from public.location_areas
        where organization_id = o and location_id = loc and parent_id = parent and name = rec.new_spot and archived_at is null;
      if child is null then
        insert into public.location_areas (organization_id, location_id, parent_id, name)
          values (o, loc, parent, rec.new_spot) returning id into child;
      end if;
    end if;
    update public.location_areas set image = pg_temp.label_picture(rec.big, rec.small, rec.tone) where id = child;
  end loop;

  -- A few items are placed in those spots, with the picture shown in their details
  for rec in select * from (values
    ('Huggies',     'Size 3', 'Baby room',         'Size 3 bin'),
    ('Pampers',     'Size 5', 'Baby room',         'Size 5 bin'),
    ('Canned soup', '',       'Pantry and fridge', 'Top shelf')
  ) v(item, variant, place, spot) loop
    select id into loc from public.locations where organization_id = o and name = rec.place;
    select id into child from public.location_areas
      where organization_id = o and location_id = loc and name = rec.spot and archived_at is null;
    select id into parent from public.items
      where organization_id = o and lower(name) = lower(rec.item) and coalesce(attributes ->> 'variant', '') = rec.variant and archived_at is null limit 1;
    continue when loc is null or child is null or parent is null;
    -- Written straight to the notes (what post_observation does for a spot), since it needs an active member to run as.
    -- Not added again if the item already has this newest note.
    continue when exists (
      select 1 from (select area_id, show_picture from public.observations
        where organization_id = o and item_id = parent and location_id = loc and kind = 'where'
        order by observed_at desc limit 1) newest where newest.area_id = child and newest.show_picture);
    insert into public.observations (organization_id, item_id, location_id, kind, note, area_id, show_picture, observed_at, observed_by, source, client_request_id)
      values (o, parent, loc, 'where', rec.spot, child, true, clock_timestamp(), uid, null, gen_random_uuid());
  end loop;
end $$;
