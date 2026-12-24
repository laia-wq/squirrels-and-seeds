-- DEMO ONLY. Builds (or rebuilds) the private example organization "The Working Centre (demo)" with a full set of made-up data, so every screen
-- has something to show: meals and food for St. John's Kitchen, winter gear for outreach and shelter, and the furniture, clothing, bike and computer projects.
-- Sign in with laia.lehmanngimenez+workingcentre@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'The Working Centre (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('The Working Centre (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+workingcentre@gmail.com', 'joe@theworkingcentre.org']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+workingcentre@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+workingcentre@gmail.com', 'admin', 'Laia');
  end if;
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'joe@theworkingcentre.org' and revoked_at is null)
     and not exists (select 1 from public.invitations where organization_id = o and lower(email) = 'joe@theworkingcentre.org' and accepted_at is null) then
    perform public.invite_member(o, 'joe@theworkingcentre.org', 'admin', null);
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('SJ', 'St. John''s Kitchen'),
    ('MK', 'Maurita''s Kitchen'),
    ('WL', 'Worth a Second Look'),
    ('GD', 'The Green Door'),
    ('RC', 'Recycle Cycles'),
    ('CR', 'Computer Recycling'),
    ('ER', 'Shelter supply room')) v(code, name) loop
    select id into newid from public.locations where organization_id = o and lower(name) = lower(rec.name) and archived_at is null;
    if newid is null then
      insert into public.locations (organization_id, name) values (o, rec.name) returning id into newid;
    end if;
    insert into locmap values (rec.code, newid, rec.name);
  end loop;

  -- 2. Clear what is there (the append-only guards are switched off for this and back on straight after)
  alter table public.movements disable trigger movements_append_only;
  alter table public.observations disable trigger observations_append_only;
  alter table public.transaction_lines disable trigger transaction_lines_append_only;
  alter table public.transactions disable trigger transactions_append_only;
  delete from public.movements where organization_id = o;
  delete from public.observations where organization_id = o;
  delete from public.transaction_lines where organization_id = o;
  delete from public.transactions where organization_id = o;
  alter table public.movements enable trigger movements_append_only;
  alter table public.observations enable trigger observations_append_only;
  alter table public.transaction_lines enable trigger transaction_lines_append_only;
  alter table public.transactions enable trigger transactions_append_only;
  delete from public.position_balances where organization_id = o;
  delete from public.needs where organization_id = o;
  delete from public.pickups where organization_id = o;
  delete from public.follow_ups where organization_id = o;
  delete from public.pledges where organization_id = o;
  delete from public.drive_targets where organization_id = o;
  delete from public.drive_locations where organization_id = o;
  delete from public.drives where organization_id = o;
  delete from public.party_contacts where organization_id = o;
  delete from public.parties where organization_id = o;
  delete from public.location_areas where organization_id = o;
  delete from public.box_lines where organization_id = o;
  delete from public.boxes where organization_id = o;
  delete from public.items where organization_id = o;
  delete from public.programs where organization_id = o;
  -- Places left over from an earlier version of this demo are removed (nothing refers to them any more)
  delete from public.locations where organization_id = o and id not in (select id from locmap);
  update public.locations set is_collection_point = true where id in (select id from locmap);
  -- Every feature switched on, every Home card shown, every optional detail asked: a demo shows everything
  update public.org_settings set receive_fields = jsonb_build_object('donor', 'optional', 'level', 'optional', 'where', 'optional',
      'minimum', 'optional', 'expiry', 'optional', 'frozen', 'optional'),
      enabled_capabilities = array['stock', 'giveout', 'needs', 'drives', 'supporters', 'value', 'kits', 'maps'],
      home_cards = array['actions', 'attention', 'needs', 'activity'] where organization_id = o;
  update public.org_settings set give_fields = '{"recipient":"optional"}'::jsonb where organization_id = o;

  -- 3. Programs
  create temp table progmap (name text, id uuid) on commit drop;
  for rec in select * from (values
    ('St. John''s Kitchen', 'The daily meal, the drop-in and the food shared from it'),
    ('Outreach and Shelter', 'Winter gear, sleeping supplies and food bags for people living outside or in shelter'),
    ('Community Tools', 'Worth a Second Look, The Green Door, Recycle Cycles and Computer Recycling')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Prepared meals', 'Soup and stew', '', 'portions', 150, 'MK', 180, 2600, 240, 4, 1, 'flat', '', 'meals', 'St. John''s Kitchen', 3, false),
    ('Prepared meals', 'Sandwiches', '', 'portions', 60, 'SJ', 70, 1500, 85, 4, 0.5, 'flat', '', 'meals', 'St. John''s Kitchen', 2, false),
    ('Prepared meals', 'Frozen meals', '', 'portions', 200, 'MK', 260, 1700, 430, 5, 1, 'flat', 'hol', 'meals', 'St. John''s Kitchen', 90, true),
    ('Food', 'Fresh produce', '', 'lb', 300, 'MK', 420, 5200, 560, 1.8, 1, 'flat', 'harvest', 'food', 'St. John''s Kitchen', 7, false),
    ('Food', 'Bread and baked goods', '', 'loaves', 80, 'SJ', 90, 1800, 130, 3, 1, 'flat', '', 'food', 'St. John''s Kitchen', 4, false),
    ('Food', 'Dairy and eggs', '', 'units', 100, 'MK', 130, 1200, 72, 4, 2, 'flat', '', 'food', 'St. John''s Kitchen', 10, false),
    ('Food', 'Meat', '', 'lb', 150, 'MK', 180, 900, 95, 6, 1, 'flat', 'hol', 'food', 'St. John''s Kitchen', 180, true),
    ('Food', 'Canned goods', '', 'cans', 300, 'SJ', 420, 2200, 780, 1.5, 1, 'food', 'harvest', 'food', 'St. John''s Kitchen', 540, false),
    ('Food', 'Cereal and crackers', '', 'boxes', 100, 'SJ', 140, 800, 270, 4, 1, 'flat', 'harvest', 'food', 'St. John''s Kitchen', 240, false),
    ('Food', 'Rice and pasta', '', 'packages', 120, 'MK', 200, 900, 310, 2.5, 1.5, 'flat', 'harvest', 'food', 'St. John''s Kitchen', 540, false),
    ('Food', 'Juice', '', 'bottles', 60, 'SJ', 90, 600, 120, 2.5, 3, 'flat', 'hol', 'food', 'St. John''s Kitchen', 180, false),
    ('Food', 'Coffee', '', 'cans', 25, 'SJ', 30, 90, 8, 14, 2, 'flat', 'hol', 'food', 'St. John''s Kitchen', 365, false),
    ('Shelter and outreach', 'Sleeping bags', '', 'pieces', 40, 'ER', 24, 230, 17, 45, 4, 'winter', 'warm', 'out', 'Outreach and Shelter', 0, false),
    ('Shelter and outreach', 'Tents', '', 'pieces', 15, 'ER', 20, 70, 9, 60, 8, 'flat', '', 'out', 'Outreach and Shelter', 0, false),
    ('Shelter and outreach', 'Blankets', '', 'pieces', 50, 'ER', 45, 260, 68, 15, 3, 'winter', 'warm', 'out', 'Outreach and Shelter', 0, false),
    ('Shelter and outreach', 'Hand warmers', '', 'packs', 100, 'SJ', 60, 600, 145, 1, 0.1, 'winter', 'warm', 'out', 'Outreach and Shelter', 0, false),
    ('Food', 'Outreach grocery bags', '', 'bags', 30, 'SJ', 40, 480, 46, 12, 6, 'flat', '', 'out', 'Outreach and Shelter', 30, false),
    ('Clothing', 'Warm socks', '', 'pairs', 150, 'SJ', 120, 900, 84, 4, 0.2, 'winter', 'warm', 'winter', 'Outreach and Shelter', 0, false),
    ('Clothing', 'Winter coats', 'Adult', 'pieces', 40, 'SJ', 25, 240, 56, 40, 2.5, 'winter', 'warm', 'winter', 'Outreach and Shelter', 0, false),
    ('Clothing', 'Winter boots', 'Adult', 'pairs', 30, 'SJ', 14, 130, 11, 35, 3, 'winter', 'warm', 'winter', 'Outreach and Shelter', 0, false),
    ('Clothing', 'Hats scarves and mitts', '', 'pieces', 80, 'SJ', 60, 520, 150, 8, 0.3, 'winter', 'warm', 'winter', 'Outreach and Shelter', 0, false),
    ('Clothing', 'Everyday clothing', 'Adult', 'pieces', 200, 'GD', 620, 3400, 1380, 6, 0.7, 'flat', '', 'cloth', 'Community Tools', 0, false),
    ('Clothing', 'Everyday clothing', 'Child', 'pieces', 100, 'GD', 280, 1300, 520, 4, 0.4, 'bts', '', 'cloth', 'Community Tools', 0, false),
    ('Clothing', 'Work and interview clothing', '', 'pieces', 40, 'GD', 70, 260, 96, 15, 1.2, 'flat', '', 'cloth', 'Community Tools', 0, false),
    ('Clothing', 'Shoes', '', 'pairs', 60, 'GD', 110, 480, 175, 12, 1.8, 'flat', '', 'cloth', 'Community Tools', 0, false),
    ('Household goods', 'Dishes and kitchenware', '', 'boxes', 30, 'WL', 60, 340, 110, 15, 14, 'move', 'move', 'house', 'Community Tools', 0, false),
    ('Household goods', 'Pots and pans', '', 'sets', 15, 'WL', 24, 120, 22, 20, 8, 'move', 'move', 'house', 'Community Tools', 0, false),
    ('Household goods', 'Linens and towels', '', 'pieces', 80, 'WL', 140, 700, 240, 5, 1.2, 'flat', 'move', 'house', 'Community Tools', 0, false),
    ('Household goods', 'Small appliances', '', 'pieces', 20, 'WL', 35, 230, 52, 18, 5, 'move', 'move', 'house', 'Community Tools', 0, false),
    ('Books toys and tools', 'Books', '', 'books', 200, 'WL', 900, 2600, 1650, 2, 0.8, 'flat', '', 'house', 'Community Tools', 0, false),
    ('Books toys and tools', 'Toys', '', 'pieces', 40, 'WL', 90, 420, 190, 4, 0.8, 'holiday', '', 'house', 'Community Tools', 0, false),
    ('Books toys and tools', 'Hand tools', '', 'pieces', 20, 'WL', 45, 160, 70, 8, 2, 'flat', '', 'house', 'Community Tools', 0, false),
    ('Furniture', 'Beds and mattresses', '', 'pieces', 10, 'WL', 12, 80, 6, 90, 55, 'move', 'move', 'furn', 'Community Tools', 0, false),
    ('Furniture', 'Kitchen tables', '', 'pieces', 6, 'WL', 10, 55, 13, 45, 40, 'move', 'move', 'furn', 'Community Tools', 0, false),
    ('Furniture', 'Chairs', '', 'pieces', 20, 'WL', 36, 240, 64, 15, 12, 'move', 'move', 'furn', 'Community Tools', 0, false),
    ('Furniture', 'Couches', '', 'pieces', 4, 'WL', 7, 50, 11, 100, 90, 'move', 'move', 'furn', 'Community Tools', 0, false),
    ('Furniture', 'Dressers', '', 'pieces', 6, 'WL', 9, 60, 14, 55, 60, 'move', 'move', 'furn', 'Community Tools', 0, false),
    ('Bikes and parts', 'Adult bikes', '', 'bikes', 15, 'RC', 28, 150, 42, 100, 30, 'move', 'bike', 'bike', 'Community Tools', 0, false),
    ('Bikes and parts', 'Children''s bikes', '', 'bikes', 6, 'RC', 12, 50, 19, 20, 18, 'bts', 'bike', 'bike', 'Community Tools', 0, false),
    ('Bikes and parts', 'Bike parts and tools', '', 'pieces', 80, 'RC', 220, 640, 310, 6, 1, 'flat', 'bike', 'bike', 'Community Tools', 0, false),
    ('Bikes and parts', 'Bike lights and locks', '', 'pieces', 40, 'RC', 50, 170, 23, 12, 0.8, 'flat', 'bike', 'bike', 'Community Tools', 0, false),
    ('Computers', 'Laptops', '', 'pieces', 15, 'CR', 18, 110, 21, 120, 5, 'flat', '', 'tech', 'Community Tools', 0, false),
    ('Computers', 'Desktop computers', '', 'pieces', 8, 'CR', 20, 70, 27, 80, 18, 'flat', '', 'tech', 'Community Tools', 0, false),
    ('Computers', 'Monitors', '', 'pieces', 12, 'CR', 40, 130, 62, 35, 9, 'flat', '', 'tech', 'Community Tools', 0, false),
    ('Computers', 'Keyboards and cables', '', 'pieces', 50, 'CR', 160, 380, 240, 5, 1, 'flat', '', 'tech', 'Community Tools', 0, false),
    ('Hygiene supplies', 'Shower towels', '', 'pieces', 60, 'SJ', 80, 420, 74, 6, 1, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Soap and shampoo', '', 'kits', 80, 'SJ', 110, 700, 150, 5, 1, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Toothpaste and toothbrushes', '', 'kits', 60, 'SJ', 90, 420, 130, 4, 0.5, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Razors', '', 'packs', 40, 'SJ', 50, 260, 28, 6, 0.3, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Feminine hygiene products', '', 'packs', 40, 'SJ', 55, 280, 62, 6.5, 0.5, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Laundry detergent', '', 'bottles', 15, 'SJ', 20, 110, 24, 10, 8, 'flat', '', 'hyg', '', 0, false),
    ('Baby supplies', 'Baby wipes', '', 'packs', 20, 'SJ', 30, 110, 38, 4, 0.9, 'flat', '', 'family', '', 0, false),
    ('Baby supplies', 'Baby food pouches', '', 'pouches', 40, 'SJ', 50, 180, 66, 1.5, 0.2, 'flat', '', 'family', '', 240, false),
    ('Diapers', 'Diapers', 'Size 3', 'packages', 10, 'SJ', 14, 60, 8, 25, 2.5, 'flat', '', 'family', '', 0, false),
    ('Diapers', 'Diapers', 'Size 5', 'packages', 10, 'SJ', 14, 56, 17, 25, 2.5, 'flat', '', 'family', '', 0, false),
    ('Formula', 'Formula', 'Infant', 'cans', 10, 'SJ', 14, 50, 13, 22, 1.8, 'flat', '', 'family', '', 300, false),
    ('Animal care', 'Dog food', '', 'bags', 12, 'ER', 18, 80, 10, 30, 15, 'flat', '', 'pets', '', 0, false),
    ('Animal care', 'Cat food', '', 'cans', 40, 'ER', 60, 260, 90, 1.5, 0.4, 'flat', '', 'pets', '', 0, false);

  res := public.import_items(o, (
    select jsonb_agg(jsonb_build_object('category', s.cat, 'name', s.name, 'variant', nullif(s.variant, ''), 'unit', s.unit,
                                        'minimum', s.minimum, 'location', m.name, 'quantity', s.opening, 'program', nullif(s.prog, '')))
    from stock s join locmap m on m.code = s.loc));
  if (res ->> 'ok')::boolean is not true then raise exception 'Import failed: %', res; end if;

  alter table stock add column iid uuid;
  update stock s set iid = (select i.id from public.items i
      where i.organization_id = o and lower(i.name) = lower(s.name) and coalesce(i.attributes ->> 'variant', '') = s.variant
        and i.program_id is not distinct from (select pm.id from progmap pm where pm.name = s.prog));
  if exists (select 1 from stock where iid is null) then raise exception 'An item was not created'; end if;
  update public.items i set unit_value = s.price, piece_weight = s.wt, piece_weight_unit = 'lb'
    from (select distinct iid, price, wt from stock) s where i.id = s.iid;

  -- 5. Maps: a floor plan for each place with named areas, and "where to find it" notes
  create temp table areas (loc text, name text, x numeric, y numeric, w numeric, h numeric) on commit drop;
  insert into areas values
    ('SJ', 'Dry food shelves', 4, 6, 44, 28),
    ('SJ', 'Fridge', 52, 6, 20, 28),
    ('SJ', 'Outreach cupboard', 76, 6, 20, 28),
    ('SJ', 'Winter clothing racks', 4, 42, 44, 24),
    ('SJ', 'Showers and laundry', 52, 42, 44, 24),
    ('SJ', 'Family cupboard', 4, 74, 92, 20),
    ('MK', 'Walk-in cooler', 4, 6, 44, 44),
    ('MK', 'Freezers', 52, 6, 44, 44),
    ('MK', 'Dry storage', 4, 58, 92, 34),
    ('WL', 'Furniture floor', 4, 6, 60, 52),
    ('WL', 'Housewares aisle', 68, 6, 28, 52),
    ('WL', 'Books and toys', 4, 66, 44, 28),
    ('WL', 'Drop-off door', 52, 66, 44, 28),
    ('GD', 'Adult racks', 4, 6, 60, 52),
    ('GD', 'Children''s racks', 68, 6, 28, 52),
    ('GD', 'Sorting table', 4, 66, 92, 28),
    ('RC', 'Finished bikes', 4, 6, 44, 52),
    ('RC', 'Waiting for repair', 52, 6, 44, 52),
    ('RC', 'Parts bins', 4, 66, 92, 28),
    ('CR', 'To be tested', 4, 6, 44, 44),
    ('CR', 'Ready to go', 52, 6, 44, 44),
    ('CR', 'Cables and parts', 4, 58, 92, 34),
    ('ER', 'Sleeping gear', 4, 6, 60, 52),
    ('ER', 'Pet food shelf', 68, 6, 28, 52),
    ('ER', 'Door shelves', 4, 66, 92, 28);
  for a in select code, id from locmap loop
    svg := '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#f5f1e6"/>'
        || '<rect x="4" y="4" width="392" height="252" fill="none" stroke="#1f3b2d" stroke-width="3"/>'
        || coalesce((select string_agg(format(
             '<rect x="%s" y="%s" width="%s" height="%s" rx="4" fill="#dfe8d8" stroke="#1f3b2d" stroke-width="1.5"/>',
             ar.x * 4, ar.y * 2.6, ar.w * 4, ar.h * 2.6), '')
           from areas ar where ar.loc = a.code), '')
        || '</svg>';
    update public.locations set map_image = 'data:image/svg+xml;charset=utf-8,'
      || replace(replace(replace(replace(replace(svg, '%', '%25'), '<', '%3C'), '>', '%3E'), '#', '%23'), '"', '%22')
      where id = a.id;
    insert into public.location_areas (organization_id, location_id, name, x, y, w, h)
      select o, a.id, ar.name, ar.x, ar.y, ar.w, ar.h from areas ar where ar.loc = a.code;
  end loop;

  create temp table wh (name text, variant text, loc text, area text) on commit drop;
  insert into wh values
    ('Canned goods', '', 'SJ', 'Dry food shelves'),
    ('Cereal and crackers', '', 'SJ', 'Dry food shelves'),
    ('Coffee', '', 'SJ', 'Dry food shelves'),
    ('Sandwiches', '', 'SJ', 'Fridge'),
    ('Outreach grocery bags', '', 'SJ', 'Outreach cupboard'),
    ('Hand warmers', '', 'SJ', 'Outreach cupboard'),
    ('Winter coats', 'Adult', 'SJ', 'Winter clothing racks'),
    ('Winter boots', 'Adult', 'SJ', 'Winter clothing racks'),
    ('Warm socks', '', 'SJ', 'Winter clothing racks'),
    ('Shower towels', '', 'SJ', 'Showers and laundry'),
    ('Soap and shampoo', '', 'SJ', 'Showers and laundry'),
    ('Laundry detergent', '', 'SJ', 'Showers and laundry'),
    ('Diapers', 'Size 3', 'SJ', 'Family cupboard'),
    ('Formula', 'Infant', 'SJ', 'Family cupboard'),
    ('Fresh produce', '', 'MK', 'Walk-in cooler'),
    ('Soup and stew', '', 'MK', 'Walk-in cooler'),
    ('Frozen meals', '', 'MK', 'Freezers'),
    ('Meat', '', 'MK', 'Freezers'),
    ('Rice and pasta', '', 'MK', 'Dry storage'),
    ('Beds and mattresses', '', 'WL', 'Furniture floor'),
    ('Couches', '', 'WL', 'Furniture floor'),
    ('Kitchen tables', '', 'WL', 'Furniture floor'),
    ('Dishes and kitchenware', '', 'WL', 'Housewares aisle'),
    ('Small appliances', '', 'WL', 'Housewares aisle'),
    ('Books', '', 'WL', 'Books and toys'),
    ('Everyday clothing', 'Adult', 'GD', 'Adult racks'),
    ('Everyday clothing', 'Child', 'GD', 'Children''s racks'),
    ('Adult bikes', '', 'RC', 'Finished bikes'),
    ('Bike parts and tools', '', 'RC', 'Parts bins'),
    ('Laptops', '', 'CR', 'Ready to go'),
    ('Keyboards and cables', '', 'CR', 'Cables and parts'),
    ('Sleeping bags', '', 'ER', 'Sleeping gear'),
    ('Tents', '', 'ER', 'Sleeping gear'),
    ('Dog food', '', 'ER', 'Pet food shelf');
  for rec in
    select s.iid as item_id, lm.id as loc_id, la.id as area_id
    from wh w
    join (select distinct name, variant, iid from stock) s on s.name = w.name and s.variant = w.variant
    join locmap lm on lm.code = w.loc
    join public.location_areas la on la.organization_id = o and la.location_id = lm.id and la.name = w.area
  loop
    perform public.post_observation(o, gen_random_uuid(), jsonb_build_array(jsonb_build_object(
      'item_id', rec.item_id, 'kind', 'where', 'location_id', rec.loc_id, 'area_id', rec.area_id)));
  end loop;

  -- 6. Donors, organizers and partners (made up), with contact details
  create temp table pmap (key text, id uuid, type text) on commit drop;
  for rec in select * from (values
    ('foodbank', 'Regional Food Bank (example)', 'partner'),
    ('grocer', 'Market District Grocer (example)', 'donor'),
    ('bakery', 'Victoria Street Bakery (example)', 'donor'),
    ('farm', 'Wellesley Market Farm (example)', 'donor'),
    ('church', 'St. Mark''s Parish Group (example)', 'organizer'),
    ('students', 'University Student Volunteers (example)', 'organizer'),
    ('cyclists', 'Iron Horse Cycling Club (example)', 'organizer'),
    ('union', 'Waterloo Trades Association (example)', 'organizer'),
    ('school', 'Downtown Collegiate Council (example)', 'organizer'),
    ('tech', 'King Street Software Company (example)', 'donor'),
    ('furn', 'Uptown Furniture Store (example)', 'donor')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('grocer', 'manager@marketgrocer.example.org', '519-555-0141', 'Surplus produce and dairy, pickup Monday and Thursday mornings.'),
    ('bakery', 'orders@victoriabakery.example.org', '519-555-0142', 'Day-old bread most afternoons.'),
    ('church', 'outreach@stmarks.example.org', '519-555-0143', 'Knits and buys warm socks every winter.'),
    ('students', 'volunteer@students.example.org', '519-555-0144', 'Brings furniture at student move-out.'),
    ('tech', 'itteam@kingsoftware.example.org', '519-555-0145', 'Retires laptops a few times a year. Call before pickup.'),
    ('union', 'hall@trades.example.org', '519-555-0146', 'Runs a winter gear collection at the hall.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('move', 'Move-In Furnishing Drive', 'students', '2026-09-14', '2026-10-09', 'closed', 'Furniture and housewares for people moving into housing.', 'Community Tools'),
    ('harvest', 'Thanksgiving Food Drive', 'church', '2026-09-28', '2026-10-16', 'closed', 'Pantry staples for St. John''s Kitchen.', 'St. John''s Kitchen'),
    ('bike', 'Fall Bike Roundup', 'cyclists', '2026-09-21', '2026-10-30', 'closed', 'Used bikes and parts to refurbish.', 'Community Tools'),
    ('warm', 'Winter Warmth Drive', 'union', '2026-10-26', '2027-01-15', 'open', 'Sleeping bags, socks, boots and coats for people outside this winter.', 'Outreach and Shelter'),
    ('hol', 'Holiday Kitchen Drive', 'grocer', '2026-11-23', '2026-12-23', 'open', 'Meat, coffee, juice and frozen meals for the holiday weeks.', 'St. John''s Kitchen'),
    ('spring', 'New Year Housewarming Drive', 'school', '2027-01-11', '2027-02-12', 'planned', 'Kitchen boxes and bedding for new apartments.', 'Community Tools')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('move', 'WL'),
    ('harvest', 'SJ'),
    ('harvest', 'MK'),
    ('bike', 'RC'),
    ('warm', 'SJ'),
    ('warm', 'ER'),
    ('hol', 'SJ'),
    ('hol', 'MK'),
    ('spring', 'WL')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('move', 'Beds and mattresses', '', 80),
    ('move', 'Chairs', '', 220),
    ('move', 'Dishes and kitchenware', '', 300),
    ('harvest', 'Canned goods', '', 1200),
    ('harvest', 'Rice and pasta', '', 500),
    ('bike', 'Adult bikes', '', 120),
    ('bike', 'Children''s bikes', '', 40),
    ('warm', 'Sleeping bags', '', 250),
    ('warm', 'Warm socks', '', 1000),
    ('warm', 'Winter boots', 'Adult', 150),
    ('warm', 'Winter coats', 'Adult', 220),
    ('hol', 'Meat', '', 500),
    ('hol', 'Coffee', '', 100),
    ('hol', 'Frozen meals', '', 800)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('spring', 'Household goods', 250, 'pieces')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_students', 'move', 'students', 'Chairs from student move-out', 60, 'pieces', '2026-10-02'),
    ('p_church', 'harvest', 'church', 'Canned goods from the Thanksgiving collection', 300, 'cans', '2026-10-09'),
    ('p_cyclists', 'bike', 'cyclists', 'Used bikes from the fall ride', 35, 'bikes', '2026-10-24'),
    ('p_union', 'warm', 'union', 'Sleeping bags collected at the hall', 60, 'pieces', '2026-11-13'),
    ('p_church2', 'warm', 'church', 'Warm socks from parishioners', 200, 'pairs', '2026-12-11'),
    ('p_grocer', 'hol', 'grocer', 'Coffee for the drop-in', 40, 'cans', '2026-12-09'),
    ('p_farm', 'hol', 'farm', 'Root vegetables for the holiday meals', 400, 'lb', '2026-12-15'),
    ('p_school', 'spring', 'school', 'Kitchen boxes for new apartments', 40, 'boxes', '2027-02-05')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('students', 'move', '2026-10-13', 'Thank the student volunteers for the furniture', 'done', '2026-10-13 15:00'),
    ('church', 'harvest', '2026-10-20', 'Thank St. Mark''s for the Thanksgiving food', 'done', '2026-10-20 11:00'),
    ('cyclists', 'bike', '2026-11-04', 'Tell the cycling club how many bikes are back on the road', 'done', '2026-11-04 13:00'),
    ('union', 'warm', '2026-11-30', 'Thank the trades association for the sleeping bags', 'open', null),
    ('tech', null, '2026-12-10', 'Arrange the pickup of retired laptops', 'open', null),
    ('farm', 'hol', '2026-12-11', 'Confirm the vegetable delivery date', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-10-01 12:00' end
  from (values
    ('Sleeping bags', '', 'urgent', 60, true, 'open', 'Cold nights and people sleeping outside'),
    ('Winter boots', 'Adult', 'urgent', 40, true, 'open', 'Larger sizes especially'),
    ('Warm socks', '', 'urgent', 200, true, 'open', null),
    ('Coffee', '', 'normal', 30, true, 'open', 'The drop-in goes through it fast'),
    ('Meat', '', 'normal', 150, true, 'open', 'For the holiday meals'),
    ('Beds and mattresses', '', 'normal', 12, true, 'open', 'People moving into housing this month'),
    ('Bike lights and locks', '', 'low', 30, true, 'open', null),
    ('Chairs', '', 'low', 40, false, 'resolved', 'Filled by the Move-In drive')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history from 2026-09-14: pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_students', 'Chairs', '', 'WL', 60, 2),
    ('p_church', 'Canned goods', '', 'SJ', 300, 3),
    ('p_cyclists', 'Adult bikes', '', 'RC', 35, 5),
    ('p_union', 'Sleeping bags', '', 'ER', 60, 8);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('move', 0, 3),
    ('bike', 1, 6),
    ('harvest', 2, 4),
    ('warm', 6, 12),
    ('hol', 10, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('meals', 'Meals cooked at the commissary kitchen', 'Served at the daily meal'),
    ('food', 'Food donations', 'Used and shared at St. John''s Kitchen'),
    ('out', 'Outreach donations', 'Taken out by outreach workers'),
    ('winter', 'Winter clothing donations', 'Given out: winter clothing'),
    ('cloth', 'Clothing donations', 'Went home with shoppers: clothing'),
    ('house', 'Housewares donations', 'Went to a new home: housewares'),
    ('furn', 'Furniture drop-offs and pickups', 'Went to a new home: furniture'),
    ('bike', 'Used bikes and parts', 'Bikes and parts out of the shop'),
    ('tech', 'Computer donations', 'Refurbished and sent out'),
    ('hyg', 'Hygiene donations', 'Showers and drop-in: hygiene'),
    ('family', 'Baby and family donations', 'Given out: baby supplies'),
    ('pets', 'Pet food donations', 'Given out: pet food');

  perform setseed(0.37);
  -- What makes the charts interesting: whole kinds of goods have big and quiet weeks together (group factors), the whole
  -- organization has a trend with a holiday dip and a pre-holiday surge (week factors), and single items arrive in lumps.
  create temp table gw (grp text, w int, fi numeric, fo numeric) on commit drop;
  insert into gw select g.grp, gs.w, 0.25 + random() * 1.9, 0.45 + random() * 1.3
    from (select distinct grp from stock) g cross join generate_series(0, 12) as gs(w);
  create temp table gl (w int, fi numeric, fo numeric) on commit drop;
  insert into gl select gs.w,
      (0.75 + 0.035 * gs.w) * (0.7 + random() * 0.6) * case gs.w when 7 then 0.55 when 2 then 0.7 when 11 then 1.4 when 12 then 1.2 else 1 end,
      (0.85 + 0.025 * gs.w) * (0.75 + random() * 0.5) * case gs.w when 7 then 0.75 when 10 then 1.3 when 11 then 1.35 else 1 end
    from generate_series(0, 12) as gs(w);
  create temp table wk on commit drop as
  with base as (
    select s.iid as item_id, lm.id as loc_id, s.name, s.variant, s.cat, s.price, s.opening, s.fin, s.rtot, s.shelf, s.frz, s.grp,
           coalesce(p.qty, 0) as pq, p.w as pw, p.pkey, gs.w, floor(random() * 3)::int as bk,
           case when dw.code is not null and gs.w between dw.a and dw.b then s.drv else 'none' end as eff,
           (case when random() < 0.3 then 0.05 else 0.3 + random() * 2.0 end) * gw.fi * gl.fi * case s.season when 'winter' then case when gs.w >= 7 then 3.0 else 0.4 end when 'bts' then case when gs.w <= 3 then 4.0 else 0.25 end when 'food' then case when gs.w >= 8 then 3.0 else 0.7 end when 'holiday' then case when gs.w >= 10 then 3.5 else 0.5 end when 'move' then case when gs.w <= 2 then 3.0 else 0.6 end when 'paint' then case when gs.w <= 5 then 2.2 else 0.6 end else 1 + 0.04 * gs.w end as win,
           (case when random() < 0.12 then 0.1 else 0.5 + random() * 1.1 end) * gw.fo * gl.fo * case s.season when 'winter' then case when gs.w >= 8 then 2.5 else 0.5 end when 'bts' then case when gs.w <= 4 then 3.0 else 0.3 end when 'food' then 1 + 0.1 * gs.w when 'holiday' then case when gs.w >= 11 then 3.0 else 0.6 end when 'move' then case when gs.w <= 3 then 2.5 else 0.6 end when 'paint' then case when gs.w <= 6 then 1.8 else 0.5 end else 1 + 0.04 * gs.w end as wout
    from stock s
    join locmap lm on lm.code = s.loc
    left join pq p on p.name = s.name and p.variant = s.variant and p.loc = s.loc
    left join dw on dw.code = s.drv
    cross join generate_series(0, 12) as gs(w)
    join gw on gw.grp = s.grp and gw.w = gs.w
    join gl on gl.w = gs.w
  ), step as (
    select b.*, round((b.rtot - b.pq) * b.win / sum(b.win) over (partition by b.item_id, b.loc_id))::int as rq from base b
  )
  select item_id, loc_id, name, variant, cat, price, opening, fin, shelf, frz, grp, pq, pw, pkey, w, bk, eff, rq, wout,
         (opening + sum(rq) over (partition by item_id, loc_id) + pq - fin) as gtot, 0 as ge
  from step;
  alter table wk add column gq int;
  update wk x set gq = round(x.gtot * x.wout / t.sw)::int
    from (select item_id, loc_id, sum(wout) as sw from wk group by item_id, loc_id) t
    where t.item_id = x.item_id and t.loc_id = x.loc_id;
  if exists (select 1 from wk where gtot < 0) then raise exception 'A stock line would have to end above what it can reach'; end if;

  create temp table run (item_id uuid, loc_id uuid, open0 int, g int, cr int, cg int, primary key (item_id, loc_id)) on commit drop;
  insert into run select distinct item_id, loc_id, opening, gtot, 0, 0 from wk;
  create temp table tx (id uuid primary key, ts timestamptz) on commit drop;

  for wn in 0..12 loop
    update run set cr = run.cr + x.rq + case when x.pw = wn then x.pq else 0 end
      from wk x where x.item_id = run.item_id and x.loc_id = run.loc_id and x.w = wn;
    update wk set ge = case when wk.w = 12 then greatest(r.g - r.cg, 0)
                            else greatest(least(wk.gq, r.g - r.cg, r.open0 + r.cr - r.cg), 0) end
      from run r where r.item_id = wk.item_id and r.loc_id = wk.loc_id and wk.w = wn;
    update run set cg = run.cg + x.ge from wk x where x.item_id = run.item_id and x.loc_id = run.loc_id and x.w = wn;

    -- pledged deliveries this week
    for rec in select w2.pkey, w2.pq as qty, w2.item_id, w2.loc_id, w2.price, w2.shelf, w2.frz from wk w2
               where w2.w = wn and w2.pw = wn and w2.pq > 0 loop
      tid := (public.post_receive(o, gen_random_uuid(),
        jsonb_build_array(jsonb_build_object('item_id', rec.item_id, 'quantity', rec.qty, 'location_id', rec.loc_id,
          'expires_on', case when rec.shelf > 0 then (date '2026-09-14' + 7 * wn + rec.shelf)::text end,
          'frozen_on', case when rec.frz then (date '2026-09-14' + 7 * wn)::text end,
          'value', jsonb_build_object('status', 'estimated', 'amount', round(rec.qty * rec.price, 2), 'currency', 'CAD',
                                      'method', 'staff_estimate'))),
        party => (select party from plmap where key = rec.pkey), note => (select note from plmap where key = rec.pkey),
        drive => (select drive from plmap where key = rec.pkey), pledge => (select id from plmap where key = rec.pkey),
        complete_pledge => true) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-09-14' + 7 * wn + time '14:00' + random() * interval '2 hours');
    end loop;

    -- weekly drop-offs, one receipt per drive and kind of goods
    -- (up to three receipts per kind of goods, on different days: mostly Tuesday, Thursday and Saturday)
    gi := 0;
    for gr in select distinct eff, wk.grp as g, bk from wk where w = wn and rq > 0 order by eff, g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 1, 1, 2, 3, 3, 3, 4, 5, 5, 6])[1 + floor(random() * 11)::int];
      if wn = 12 then dayoff := least(dayoff, 0); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc_id,
               'expires_on', case when shelf > 0 then (date '2026-09-14' + 7 * wn + dayoff + shelf)::text end,
               'frozen_on', case when frz then (date '2026-09-14' + 7 * wn + dayoff)::text end,
               'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price * (0.8 + random() * 0.4)::numeric, 2),
                                           'currency', 'CAD', 'method', 'staff_estimate')))
        into lines from wk where w = wn and rq > 0 and eff = gr.eff and wk.grp = gr.g and wk.bk = gr.bk;
      did := (select id from dv where code = gr.eff);
      pid := par[1 + floor(power(random(), 1.7) * ndon)::int];
      tid := (public.post_receive(o, gen_random_uuid(), lines, party => pid,
                note => coalesce((select recv from gn where gn.grp = gr.g), 'Weekly drop-off'), drive => did)
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-09-14' + 7 * wn + dayoff + time '09:00' + random() * interval '8 hours');
    end loop;

    -- weekly give-outs, one record per kind of goods
    -- (give-outs happen on different days too: busiest Thursday to Saturday)
    gi := 0;
    for gr in select distinct wk.grp as g, bk from wk where w = wn and ge > 0 order by g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 2, 3, 3, 3, 4, 4, 5, 5, 5, 6, 0])[1 + floor(random() * 12)::int];
      if wn = 12 then dayoff := least(dayoff, 0); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', ge, 'location_id', loc_id))
        into lines from wk where w = wn and ge > 0 and wk.grp = gr.g and wk.bk = gr.bk;
      tid := (public.post_give(o, gen_random_uuid(), lines,
                note => coalesce((select give from gn where gn.grp = gr.g), 'Weekly give-out')) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-09-14' + 7 * wn + dayoff + time '10:00' + random() * interval '8 hours');
    end loop;
  end loop;

  for rec in select id from public.transactions where organization_id = o and kind = 'count' loop
    insert into tx values (rec.id, timestamptz '2026-09-07 10:00' + random() * interval '3 hours');
  end loop;

  -- Give the history its real dates (guards off only for this)
  alter table public.movements disable trigger movements_append_only;
  alter table public.observations disable trigger observations_append_only;
  alter table public.transactions disable trigger transactions_append_only;
  update public.transactions t set occurred_at = x.ts, created_at = x.ts from tx x where t.id = x.id;
  -- Different people hand things out, so the give-out log has someone to show
  update public.transactions t set helper_name = (array['Maria L.', 'Dev P.', 'Sam K.', 'Priya N.', 'Jordan T.'])[1 + abs(hashtext(t.id::text)) % 5]
   where t.organization_id = o and t.kind = 'give';
  update public.movements m set created_at = x.ts
    from public.transaction_lines l join tx x on x.id = l.transaction_id where m.transaction_line_id = l.id;
  update public.observations set observed_at = timestamptz '2026-09-07 11:00' + random() * interval '3 hours' where organization_id = o;
  alter table public.movements enable trigger movements_append_only;
  alter table public.observations enable trigger observations_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  -- Every line must end exactly where the stock list says
  select count(*) into n
  from stock s join locmap lm on lm.code = s.loc
  where coalesce((select sum(m.quantity_delta) from public.movements m where m.item_id = s.iid and m.location_id = lm.id), 0) <> s.fin;
  if n <> 0 then raise exception 'Stock does not end where it should for % lines, so nothing was changed', n; end if;

  -- 10. Long-term stock (frozen or long-dated food) and ready-made boxes and bags
  update public.items i set stock_kind = 'longterm'
   where i.organization_id = o and exists (select 1 from public.transaction_lines l join public.transactions t on t.id = l.transaction_id
           where l.item_id = i.id and (l.frozen_on is not null or l.expires_on - t.created_at::date >= 150));
  insert into public.boxes (organization_id, name)
  select o, v.name from (values ('Outreach winter kit'),
    ('Shower kit'),
    ('Move-in kitchen set'),
    ('New home furniture')) v(name);
  insert into public.box_lines (box_id, organization_id, item_id, quantity)
  select b.id, o, s.iid, v.q from (values
    ('Outreach winter kit', 'Sleeping bags', '', 1),
    ('Outreach winter kit', 'Warm socks', '', 2),
    ('Outreach winter kit', 'Hats scarves and mitts', '', 1),
    ('Outreach winter kit', 'Hand warmers', '', 3),
    ('Outreach winter kit', 'Outreach grocery bags', '', 1),
    ('Shower kit', 'Shower towels', '', 1),
    ('Shower kit', 'Soap and shampoo', '', 1),
    ('Shower kit', 'Toothpaste and toothbrushes', '', 1),
    ('Shower kit', 'Razors', '', 1),
    ('Move-in kitchen set', 'Dishes and kitchenware', '', 1),
    ('Move-in kitchen set', 'Pots and pans', '', 1),
    ('Move-in kitchen set', 'Linens and towels', '', 2),
    ('Move-in kitchen set', 'Small appliances', '', 1),
    ('New home furniture', 'Beds and mattresses', '', 1),
    ('New home furniture', 'Kitchen tables', '', 1),
    ('New home furniture', 'Chairs', '', 2),
    ('New home furniture', 'Dressers', '', 1)) v(box, n, var, q)
  join public.boxes b on b.organization_id = o and b.name = v.box
  join (select distinct name, variant, iid from stock) s on s.name = v.n and s.variant = v.var;
end $$;
