-- DEMO ONLY. Builds (or rebuilds) the private example organization "Reception House (demo)" with a full set of made-up data, so every screen
-- has something to show: donations for newly arrived families (household goods, winter clothing, hygiene, baby supplies), drives with sponsor groups and schools, and a welcome kit program with dated food and meals.
-- Sign in with laia.lehmanngimenez+receptionhouse@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'Reception House (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('Reception House (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+receptionhouse@gmail.com', 'wranus@receptionhouse.ca', 'mani@receptionhouse.ca']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+receptionhouse@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+receptionhouse@gmail.com', 'admin', 'Laia');
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('DR', 'Donation room'),
    ('WS', 'Welcome supply room'),
    ('CL', 'Clothing room'),
    ('KP', 'Kitchen and pantry'),
    ('BR', 'Baby and family room')) v(code, name) loop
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

  -- 3. Programs
  create temp table progmap (name text, id uuid) on commit drop;
  for rec in select * from (values
    ('Arrival Welcome Kits', 'Kits and first meals for families on the day they arrive. Funded separately, so its supplies are counted separately')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Household goods', 'Bedding sets', '', 'sets', 20, 'DR', 30, 110, 36, 55, 6, 'flat', 'house', 'house', '', 0, false),
    ('Household goods', 'Towels', '', 'pieces', 40, 'DR', 60, 200, 80, 8, 1, 'flat', 'house', 'house', '', 0, false),
    ('Household goods', 'Dishes and cutlery', '', 'sets', 20, 'DR', 30, 90, 24, 25, 6, 'flat', 'house', 'house', '', 0, false),
    ('Household goods', 'Pots and pans', '', 'sets', 12, 'DR', 16, 60, 10, 40, 8, 'flat', 'house', 'house', '', 0, false),
    ('Household goods', 'Kettles and small appliances', '', 'pieces', 10, 'DR', 12, 40, 14, 30, 3, 'flat', '', 'house', '', 0, false),
    ('Household goods', 'Cleaning supplies', '', 'kits', 25, 'WS', 35, 110, 50, 12, 3, 'flat', '', 'house', '', 0, false),
    ('Household goods', 'Laundry baskets', '', 'pieces', 10, 'DR', 12, 40, 16, 10, 1, 'flat', '', 'house', '', 0, false),
    ('Clothing', 'Winter coats', 'Adult', 'pieces', 25, 'CL', 30, 150, 44, 40, 2.5, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter coats', 'Child', 'pieces', 25, 'CL', 24, 140, 18, 35, 2, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter boots', 'Adult', 'pairs', 20, 'CL', 20, 100, 26, 35, 3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter boots', 'Child', 'pairs', 20, 'CL', 16, 90, 12, 30, 1.8, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Hats scarves and mitts', '', 'pieces', 50, 'CL', 70, 240, 100, 8, 0.3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Everyday clothing', 'Adult', 'pieces', 60, 'CL', 90, 300, 120, 10, 1, 'flat', '', 'cloth', '', 0, false),
    ('Clothing', 'Everyday clothing', 'Child', 'pieces', 60, 'CL', 90, 300, 110, 8, 0.8, 'flat', '', 'cloth', '', 0, false),
    ('Clothing', 'Backpacks', '', 'pieces', 25, 'CL', 20, 110, 30, 25, 1.5, 'bts', 'bts', 'cloth', '', 0, false),
    ('Hygiene supplies', 'Shampoo and soap', '', 'kits', 40, 'WS', 60, 180, 70, 7, 1, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Toothpaste and toothbrushes', '', 'kits', 40, 'WS', 60, 160, 85, 4.5, 0.5, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Feminine hygiene products', '', 'packs', 30, 'WS', 40, 130, 24, 6.5, 0.5, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Razors and deodorant', '', 'kits', 25, 'WS', 35, 100, 38, 8, 0.5, 'flat', '', 'hyg', '', 0, false),
    ('Baby supplies', 'Baby wipes', '', 'packs', 30, 'BR', 40, 140, 55, 4, 0.9, 'flat', 'baby', 'baby', '', 0, false),
    ('Baby supplies', 'Strollers and car seats', '', 'pieces', 6, 'BR', 8, 30, 5, 90, 18, 'flat', 'baby', 'baby', '', 0, false),
    ('Baby supplies', 'Baby food pouches', '', 'pouches', 60, 'BR', 80, 220, 110, 1.5, 0.2, 'flat', '', 'baby', '', 240, false),
    ('Diapers', 'Diapers', 'Size 3', 'packages', 15, 'BR', 20, 80, 11, 25, 2.5, 'flat', 'baby', 'baby', '', 0, false),
    ('Diapers', 'Diapers', 'Size 5', 'packages', 15, 'BR', 20, 70, 28, 25, 2.5, 'flat', 'baby', 'baby', '', 0, false),
    ('Formula', 'Formula', 'Infant', 'cans', 20, 'BR', 25, 80, 20, 22, 1.8, 'flat', '', 'baby', '', 300, false),
    ('Animal care', 'Cat food', '', 'cans', 20, 'KP', 30, 80, 26, 1.5, 0.4, 'flat', '', 'pets', '', 0, false),
    ('Food', 'Rice', '', 'bags', 30, 'KP', 40, 120, 52, 6, 4.4, 'flat', 'kit', 'food', '', 0, false),
    ('Food', 'Lentils and chickpeas', '', 'lb', 40, 'KP', 60, 220, 70, 1.8, 1, 'flat', 'kit', 'food', '', 540, false),
    ('Food', 'Cooking oil', '', 'bottles', 20, 'KP', 30, 90, 34, 6, 2, 'flat', 'kit', 'food', '', 0, false),
    ('Food', 'Tea and coffee', '', 'boxes', 20, 'KP', 30, 100, 40, 7, 0.6, 'flat', '', 'food', '', 0, false),
    ('Food', 'Canned tomatoes', '', 'cans', 60, 'KP', 90, 260, 110, 1.5, 1, 'flat', '', 'food', '', 0, false),
    ('Food', 'Pasta', '', 'packages', 40, 'KP', 60, 160, 70, 2, 1.1, 'flat', '', 'food', '', 0, false),
    ('Household goods', 'Welcome kits', '', 'kits', 15, 'WS', 20, 90, 24, 60, 12, 'flat', 'kit', 'kit', 'Arrival Welcome Kits', 0, false),
    ('Hygiene supplies', 'Welcome hygiene bags', '', 'bags', 15, 'WS', 20, 100, 28, 14, 1.5, 'flat', 'kit', 'kit', 'Arrival Welcome Kits', 0, false),
    ('Food', 'First-day grocery bags', '', 'bags', 12, 'KP', 16, 80, 20, 30, 12, 'flat', 'kit', 'kit', 'Arrival Welcome Kits', 90, false),
    ('Food', 'Bread and fresh fruit', '', 'bags', 15, 'KP', 20, 240, 18, 6, 3, 'flat', '', 'kit', 'Arrival Welcome Kits', 5, false),
    ('Prepared meals', 'Arrival dinners', '', 'portions', 20, 'KP', 30, 260, 36, 6, 1, 'flat', '', 'kit', 'Arrival Welcome Kits', 4, false),
    ('Prepared meals', 'Frozen halal meals', '', 'portions', 30, 'KP', 40, 240, 62, 5, 1, 'flat', '', 'kit', 'Arrival Welcome Kits', 120, true);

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
    ('DR', 'Intake table', 4, 6, 44, 40),
    ('DR', 'Bedding and towels', 52, 6, 44, 40),
    ('DR', 'Kitchen and dishes', 4, 54, 44, 38),
    ('DR', 'Small appliances', 52, 54, 44, 38),
    ('WS', 'Welcome kit shelves', 4, 6, 44, 40),
    ('WS', 'Hygiene shelves', 52, 6, 44, 40),
    ('WS', 'Cleaning supplies', 4, 54, 92, 38),
    ('CL', 'Coats and boots', 4, 6, 44, 40),
    ('CL', 'Adult clothing', 52, 6, 44, 40),
    ('CL', 'Children clothing', 4, 54, 44, 38),
    ('CL', 'Backpacks', 52, 54, 44, 38),
    ('KP', 'Dry pantry', 4, 6, 44, 40),
    ('KP', 'Fridge', 52, 6, 20, 40),
    ('KP', 'Freezer', 76, 6, 20, 40),
    ('KP', 'Grocery bag packing', 4, 54, 92, 38),
    ('BR', 'Diapers by size', 4, 6, 44, 40),
    ('BR', 'Formula and feeding', 52, 6, 44, 40),
    ('BR', 'Strollers and car seats', 4, 54, 92, 38);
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
    ('Bedding sets', '', 'DR', 'Bedding and towels'),
    ('Towels', '', 'DR', 'Bedding and towels'),
    ('Dishes and cutlery', '', 'DR', 'Kitchen and dishes'),
    ('Pots and pans', '', 'DR', 'Kitchen and dishes'),
    ('Kettles and small appliances', '', 'DR', 'Small appliances'),
    ('Welcome kits', '', 'WS', 'Welcome kit shelves'),
    ('Welcome hygiene bags', '', 'WS', 'Welcome kit shelves'),
    ('Shampoo and soap', '', 'WS', 'Hygiene shelves'),
    ('Cleaning supplies', '', 'WS', 'Cleaning supplies'),
    ('Winter coats', 'Adult', 'CL', 'Coats and boots'),
    ('Winter coats', 'Child', 'CL', 'Coats and boots'),
    ('Everyday clothing', 'Adult', 'CL', 'Adult clothing'),
    ('Everyday clothing', 'Child', 'CL', 'Children clothing'),
    ('Backpacks', '', 'CL', 'Backpacks'),
    ('Rice', '', 'KP', 'Dry pantry'),
    ('Arrival dinners', '', 'KP', 'Fridge'),
    ('Frozen halal meals', '', 'KP', 'Freezer'),
    ('First-day grocery bags', '', 'KP', 'Grocery bag packing'),
    ('Diapers', 'Size 3', 'BR', 'Diapers by size'),
    ('Formula', 'Infant', 'BR', 'Formula and feeding'),
    ('Strollers and car seats', '', 'BR', 'Strollers and car seats');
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
    ('mosque', 'Westmount Community Centre (example)', 'organizer'),
    ('church', 'St. Paul Sponsorship Group (example)', 'organizer'),
    ('school', 'Forest Heights Collegiate (example)', 'organizer'),
    ('club', 'Waterloo Rotary Club (example)', 'organizer'),
    ('furn', 'Home Furnishings Outlet (example)', 'donor'),
    ('grocer', 'Community Grocer (example)', 'donor'),
    ('bakery', 'Old Town Bakery (example)', 'donor'),
    ('pharmacy', 'Westside Pharmacy (example)', 'donor'),
    ('bank', 'Regional Furniture Bank (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('mosque', 'office@westmountcc.example.org', '519-555-0901', 'Collects winter clothing and household goods before the first snowfall.'),
    ('church', 'sponsors@stpaul.example.org', '519-555-0902', 'Furnishes apartments for families they sponsor.'),
    ('school', 'leadership@forestheights.example.org', '519-555-0903', 'Runs the backpack drive in August.'),
    ('furn', 'donations@homefurnishings.example.org', '519-555-0904', 'Donates bedding and towels from returns.'),
    ('grocer', 'manager@communitygrocer.example.org', '519-555-0905', 'Sets aside staples and bread most weeks.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('bts', 'Back to School Backpack Drive', 'school', '2026-08-17', '2026-09-11', 'closed', 'Backpacks with supplies for newcomer children starting school.', ''),
    ('house', 'Household Essentials Drive', 'church', '2026-09-14', '2026-10-23', 'closed', 'Bedding, towels, dishes and pots for new apartments.', ''),
    ('baby', 'Baby Essentials Drive', 'club', '2026-10-05', '2026-11-13', 'closed', 'Diapers, formula, strollers and car seats.', ''),
    ('coat', 'Winter Clothing Drive', 'mosque', '2026-10-12', '2026-12-18', 'open', 'Coats, boots, hats and mitts in every size. Families arrive with none.', ''),
    ('kit', 'Welcome Kit Drive', 'church', '2026-11-09', '2026-12-18', 'open', 'Staples, hygiene bags and meals for families on the day they arrive.', 'Arrival Welcome Kits'),
    ('hol', 'Holiday Welcome Drive', 'school', '2026-12-07', '2026-12-16', 'planned', 'Warm gifts and groceries for families arriving in December.', '')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('bts', 'DR'),
    ('bts', 'CL'),
    ('house', 'DR'),
    ('baby', 'BR'),
    ('baby', 'DR'),
    ('coat', 'CL'),
    ('coat', 'DR'),
    ('kit', 'WS'),
    ('kit', 'KP'),
    ('hol', 'DR')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('bts', 'Backpacks', '', 110),
    ('house', 'Bedding sets', '', 110),
    ('house', 'Towels', '', 200),
    ('house', 'Dishes and cutlery', '', 90),
    ('house', 'Pots and pans', '', 60),
    ('baby', 'Diapers', 'Size 3', 80),
    ('baby', 'Strollers and car seats', '', 30),
    ('baby', 'Formula', 'Infant', 80),
    ('coat', 'Winter coats', 'Adult', 150),
    ('coat', 'Winter coats', 'Child', 140),
    ('coat', 'Winter boots', 'Child', 90),
    ('coat', 'Hats scarves and mitts', '', 240),
    ('kit', 'Welcome kits', '', 90),
    ('kit', 'Welcome hygiene bags', '', 100),
    ('kit', 'First-day grocery bags', '', 80)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('hol', 'Clothing', 150, 'pieces')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_school', 'bts', 'school', 'Backpacks with school supplies', 80, 'pieces', '2026-09-03'),
    ('p_church', 'house', 'church', 'Bedding and kitchen sets for sponsored apartments', 60, 'sets', '2026-10-06'),
    ('p_club', 'baby', 'club', 'Strollers, car seats and diapers', 40, 'pieces', '2026-10-27'),
    ('p_mosque', 'coat', 'mosque', 'Winter coats collected after Friday prayers', 80, 'pieces', '2026-11-06'),
    ('p_mosque2', 'coat', 'mosque', 'Children coats and boots', 60, 'pieces', '2026-12-04'),
    ('p_church2', 'kit', 'church', 'Assembled welcome kits', 40, 'kits', '2026-12-02'),
    ('p_grocer', 'kit', 'grocer', 'Rice, lentils and cooking oil', 80, 'bags', '2026-11-30'),
    ('p_bakery', 'kit', 'bakery', 'Bread for the first-day grocery bags', 100, 'bags', '2026-12-10'),
    ('p_school2', 'hol', 'school', 'Warm clothing collected by students', 100, 'pieces', '2026-12-14')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('school', 'bts', '2026-09-18', 'Thank Forest Heights Collegiate for the backpacks', 'done', '2026-09-18 14:00'),
    ('church', 'house', '2026-10-30', 'Thank the St. Paul sponsorship group for the household goods', 'done', '2026-10-30 10:00'),
    ('club', 'baby', '2026-11-18', 'Thank the Rotary Club for the strollers and car seats', 'open', null),
    ('mosque', 'coat', '2026-11-20', 'Thank the community centre for the coats', 'open', null),
    ('grocer', 'kit', '2026-11-25', 'Confirm the staples pickup with the Community Grocer', 'open', null),
    ('school', null, '2027-08-10', 'Plan next year''s backpack drive with Forest Heights', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values
    ('Winter coats', 'Child', 'urgent', 80, true, 'open', 'Families arriving this month have none'),
    ('Winter boots', 'Child', 'urgent', 40, true, 'open', null),
    ('Diapers', 'Size 3', 'urgent', 50, true, 'open', null),
    ('Pots and pans', '', 'normal', 20, false, 'open', 'For apartments being furnished'),
    ('Feminine hygiene products', '', 'normal', 60, true, 'open', null),
    ('Backpacks', '', 'low', 40, false, 'resolved', 'Filled by the Back to School drive')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history (Aug 24 to Nov 16): pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_school', 'Backpacks', '', 'CL', 80, 2),
    ('p_church', 'Bedding sets', '', 'DR', 60, 6),
    ('p_club', 'Strollers and car seats', '', 'BR', 25, 9),
    ('p_mosque', 'Winter coats', 'Adult', 'CL', 80, 11);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('bts', 0, 3),
    ('house', 3, 7),
    ('coat', 7, 12),
    ('baby', 5, 9),
    ('kit', 10, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('house', 'Household donations', 'Given out: household goods'),
    ('cloth', 'Clothing donations', 'Given out: clothing'),
    ('hyg', 'Hygiene donations', 'Given out: hygiene supplies'),
    ('baby', 'Baby supplies', 'Given out: baby supplies'),
    ('food', 'Pantry donations', 'Given out: pantry food'),
    ('pets', 'Pet food', 'Given out: pet food'),
    ('kit', 'Welcome kit supplies', 'Given out: welcome kits and first meals');

  perform setseed(0.81);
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
          'expires_on', case when rec.shelf > 0 then (date '2026-08-24' + 7 * wn + rec.shelf)::text end,
          'frozen_on', case when rec.frz then (date '2026-08-24' + 7 * wn)::text end,
          'value', jsonb_build_object('status', 'estimated', 'amount', round(rec.qty * rec.price, 2), 'currency', 'CAD',
                                      'method', 'staff_estimate'))),
        party => (select party from plmap where key = rec.pkey), note => (select note from plmap where key = rec.pkey),
        drive => (select drive from plmap where key = rec.pkey), pledge => (select id from plmap where key = rec.pkey),
        complete_pledge => true) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + time '14:00' + random() * interval '2 hours');
    end loop;

    -- weekly drop-offs, one receipt per drive and kind of goods
    -- (up to three receipts per kind of goods, on different days: mostly Tuesday, Thursday and Saturday)
    gi := 0;
    for gr in select distinct eff, wk.grp as g, bk from wk where w = wn and rq > 0 order by eff, g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 1, 1, 2, 3, 3, 3, 4, 5, 5, 6])[1 + floor(random() * 11)::int];
      if wn = 12 then dayoff := least(dayoff, 2); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc_id,
               'expires_on', case when shelf > 0 then (date '2026-08-24' + 7 * wn + dayoff + shelf)::text end,
               'frozen_on', case when frz then (date '2026-08-24' + 7 * wn + dayoff)::text end,
               'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price * (0.8 + random() * 0.4)::numeric, 2),
                                           'currency', 'CAD', 'method', 'staff_estimate')))
        into lines from wk where w = wn and rq > 0 and eff = gr.eff and wk.grp = gr.g and wk.bk = gr.bk;
      did := (select id from dv where code = gr.eff);
      pid := par[1 + floor(power(random(), 1.7) * ndon)::int];
      tid := (public.post_receive(o, gen_random_uuid(), lines, party => pid,
                note => coalesce((select recv from gn where gn.grp = gr.g), 'Weekly drop-off'), drive => did)
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + dayoff + time '09:00' + random() * interval '8 hours');
    end loop;

    -- weekly give-outs, one record per kind of goods
    -- (give-outs happen on different days too: busiest Thursday to Saturday)
    gi := 0;
    for gr in select distinct wk.grp as g, bk from wk where w = wn and ge > 0 order by g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 2, 3, 3, 3, 4, 4, 5, 5, 5, 6, 0])[1 + floor(random() * 12)::int];
      if wn = 12 then dayoff := least(dayoff, 2); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', ge, 'location_id', loc_id))
        into lines from wk where w = wn and ge > 0 and wk.grp = gr.g and wk.bk = gr.bk;
      tid := (public.post_give(o, gen_random_uuid(), lines,
                note => coalesce((select give from gn where gn.grp = gr.g), 'Weekly give-out')) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + dayoff + time '10:00' + random() * interval '8 hours');
    end loop;
  end loop;

  for rec in select id from public.transactions where organization_id = o and kind = 'count' loop
    insert into tx values (rec.id, timestamptz '2026-08-17 10:00' + random() * interval '3 hours');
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
  update public.observations set observed_at = timestamptz '2026-08-17 11:00' + random() * interval '3 hours' where organization_id = o;
  alter table public.movements enable trigger movements_append_only;
  alter table public.observations enable trigger observations_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  -- Every line must end exactly where the stock list says
  select count(*) into n
  from stock s join locmap lm on lm.code = s.loc
  where coalesce((select sum(m.quantity_delta) from public.movements m where m.item_id = s.iid and m.location_id = lm.id), 0) <> s.fin;
  if n <> 0 then raise exception 'Stock does not end where it should for % lines, so nothing was changed', n; end if;
end $$;
