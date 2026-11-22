-- DEMO ONLY. Builds (or rebuilds) the private example organization "Guelph-Wellington Women in Crisis (demo)" with a full set of made-up data, so every screen
-- has something to show: in-kind donations of every size and value across five rooms, with a children's program, estimated values and dated food.
-- Sign in with laia.lehmanngimenez+womenincrisis@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'Guelph-Wellington Women in Crisis (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('Guelph-Wellington Women in Crisis (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+womenincrisis@gmail.com']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+womenincrisis@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+womenincrisis@gmail.com', 'admin', 'Laia');
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('ST', 'Storage'),
    ('CL', 'Clothing closet'),
    ('PK', 'Pantry and kitchen'),
    ('CP', 'Children''s program room'),
    ('OO', 'Outreach office')) v(code, name) loop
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
    ('Children''s Program', 'Supports for children and youth. Funded separately, so its supplies are counted separately')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Hygiene supplies', 'Shampoo and conditioner', '', 'kits', 40, 'ST', 60, 170, 70, 7, 1, 'flat', 'toil', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Soap and body wash', '', 'bottles', 40, 'ST', 55, 140, 62, 4, 1, 'flat', 'toil', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Feminine hygiene products', '', 'packs', 40, 'ST', 50, 140, 28, 6.5, 0.5, 'flat', 'toil', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Toothpaste and toothbrushes', '', 'kits', 40, 'ST', 60, 120, 70, 4.5, 0.5, 'flat', 'toil', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Deodorant', '', 'pieces', 30, 'OO', 35, 90, 48, 4.5, 0.3, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Welcome bags', '', 'bags', 15, 'OO', 20, 70, 24, 18, 2, 'flat', '', 'hyg', '', 0, false),
    ('Clothing', 'Winter coats', 'Women', 'pieces', 20, 'CL', 25, 100, 38, 40, 2.5, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter coats', 'Children', 'pieces', 20, 'CL', 18, 90, 14, 35, 2, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter boots', 'Women', 'pairs', 15, 'CL', 12, 60, 18, 35, 3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter boots', 'Children', 'pairs', 12, 'CL', 10, 45, 13, 30, 1.8, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Hats, scarves and mitts', '', 'pieces', 40, 'CL', 60, 150, 70, 8, 0.3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Pajamas', '', 'pieces', 40, 'CL', 50, 140, 28, 12, 0.6, 'flat', '', 'cloth', '', 0, false),
    ('Clothing', 'Tops and pants', '', 'pieces', 50, 'CL', 80, 220, 90, 10, 1, 'flat', '', 'cloth', '', 0, false),
    ('Clothing', 'Backpacks', '', 'pieces', 20, 'CL', 15, 80, 25, 25, 1.5, 'bts', 'bts', 'cloth', '', 0, false),
    ('Household goods', 'Bedding sets', '', 'sets', 15, 'ST', 18, 60, 22, 60, 6, 'flat', '', 'home', '', 0, false),
    ('Household goods', 'Towels', '', 'pieces', 40, 'ST', 60, 130, 75, 8, 1, 'flat', '', 'home', '', 0, false),
    ('Household goods', 'Kitchen starter kits', '', 'kits', 8, 'ST', 10, 30, 9, 85, 10, 'flat', '', 'home', '', 0, false),
    ('Household goods', 'Cleaning supplies', '', 'kits', 20, 'ST', 30, 70, 36, 12, 3, 'flat', '', 'home', '', 0, false),
    ('Household goods', 'Small appliances', '', 'pieces', 6, 'ST', 6, 20, 7, 40, 4, 'flat', '', 'home', '', 0, false),
    ('Household goods', 'Lamps and small furniture', '', 'pieces', 6, 'ST', 4, 15, 6, 55, 15, 'flat', '', 'home', '', 0, false),
    ('Food', 'Canned soup', '', 'cans', 80, 'PK', 120, 300, 160, 1.8, 0.9, 'food', 'food', 'food', '', 0, false),
    ('Food', 'Canned vegetables', '', 'cans', 80, 'PK', 100, 240, 90, 1.5, 1, 'food', 'food', 'food', '', 0, false),
    ('Food', 'Pasta', '', 'packages', 60, 'PK', 90, 200, 120, 2, 1.1, 'flat', 'food', 'food', '', 0, false),
    ('Food', 'Rice', '', 'bags', 30, 'PK', 40, 90, 52, 6, 4.4, 'flat', '', 'food', '', 0, false),
    ('Food', 'Cereal', '', 'boxes', 40, 'PK', 60, 140, 70, 4.5, 0.8, 'flat', '', 'food', '', 0, false),
    ('Food', 'Peanut butter', '', 'jars', 30, 'PK', 40, 100, 28, 5, 1.2, 'flat', '', 'food', '', 0, false),
    ('Animal care', 'Dog food', '', 'bags', 8, 'ST', 10, 30, 11, 30, 15, 'flat', '', 'pets', '', 0, false),
    ('Animal care', 'Cat food', '', 'cans', 40, 'ST', 60, 140, 70, 1.5, 0.4, 'flat', '', 'pets', '', 0, false),
    ('Animal care', 'Cat litter', '', 'bags', 6, 'ST', 8, 24, 5, 15, 10, 'flat', '', 'pets', '', 0, false),
    ('Animal care', 'Pet carriers', '', 'pieces', 3, 'ST', 4, 10, 4, 45, 6, 'flat', '', 'pets', '', 0, false),
    ('Prepared meals', 'Lasagna', '', 'portions', 20, 'PK', 30, 200, 36, 4.5, 1, 'flat', '', 'meals', '', 4, false),
    ('Prepared meals', 'Chicken and rice', '', 'portions', 20, 'PK', 40, 220, 50, 4, 1, 'flat', '', 'meals', '', 120, true),
    ('Prepared meals', 'Vegetable soup', '', 'portions', 20, 'PK', 35, 200, 40, 3, 1, 'flat', '', 'meals', '', 120, true),
    ('Baby supplies', 'Baby wipes', '', 'packs', 30, 'CP', 40, 100, 55, 4, 0.9, 'flat', '', 'kids', 'Children''s Program', 0, false),
    ('Baby supplies', 'Baby bottles', '', 'pieces', 10, 'CP', 12, 30, 14, 6, 0.3, 'flat', '', 'kids', 'Children''s Program', 0, false),
    ('Baby supplies', 'Baby food pouches', '', 'pouches', 60, 'CP', 80, 200, 110, 1.5, 0.2, 'flat', '', 'kids', 'Children''s Program', 240, false),
    ('Diapers', 'Diapers', 'Size 3', 'packages', 15, 'CP', 20, 60, 11, 25, 2.5, 'flat', '', 'kids', 'Children''s Program', 0, false),
    ('Diapers', 'Diapers', 'Size 4', 'packages', 20, 'CP', 30, 90, 40, 25, 2.5, 'flat', '', 'kids', 'Children''s Program', 0, false),
    ('Formula', 'Formula', 'Infant', 'cans', 20, 'CP', 25, 70, 22, 22, 1.8, 'flat', '', 'kids', 'Children''s Program', 300, false),
    ('Household goods', 'Toys and games', '', 'pieces', 40, 'CP', 60, 160, 90, 10, 0.8, 'holiday', 'hol', 'kids', 'Children''s Program', 0, false),
    ('Household goods', 'Children''s books', '', 'pieces', 40, 'CP', 50, 130, 80, 6, 0.5, 'holiday', 'hol', 'kids', 'Children''s Program', 0, false),
    ('Household goods', 'Craft supplies', '', 'kits', 15, 'CP', 20, 60, 25, 12, 1, 'flat', '', 'kids', 'Children''s Program', 0, false),
    ('Clothing', 'School supply kits', '', 'kits', 20, 'CP', 20, 80, 24, 15, 1, 'bts', 'bts', 'kids', 'Children''s Program', 0, false),
    ('Food', 'Fruit cups', '', 'packs', 40, 'CP', 60, 200, 90, 4, 1, 'flat', '', 'kids', 'Children''s Program', 270, false),
    ('Food', 'Granola bars', '', 'boxes', 20, 'CP', 30, 90, 40, 5, 0.6, 'flat', '', 'kids', 'Children''s Program', 200, false),
    ('Food', 'Applesauce cups', '', 'packs', 30, 'CP', 40, 140, 55, 4, 1.1, 'flat', '', 'kids', 'Children''s Program', 120, false),
    ('Prepared meals', 'Kids'' lunch boxes', '', 'portions', 30, 'CP', 40, 300, 50, 4, 1, 'flat', '', 'kids', 'Children''s Program', 3, false);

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
    ('ST', 'Bedding and linens', 4, 6, 44, 40),
    ('ST', 'Kitchen starter kits', 52, 6, 44, 40),
    ('ST', 'Toiletry shelves', 4, 54, 44, 38),
    ('ST', 'Pet supplies', 52, 54, 44, 38),
    ('CL', 'Coats and boots', 4, 6, 44, 40),
    ('CL', 'Everyday clothing', 52, 6, 44, 40),
    ('CL', 'Pajamas', 4, 54, 44, 38),
    ('CL', 'Backpacks and bags', 52, 54, 44, 38),
    ('PK', 'Dry pantry', 4, 6, 44, 40),
    ('PK', 'Fridge', 52, 6, 20, 40),
    ('PK', 'Freezer', 76, 6, 20, 40),
    ('PK', 'Meal prep counter', 4, 54, 92, 38),
    ('CP', 'Toys and games', 4, 6, 44, 40),
    ('CP', 'Books and crafts', 52, 6, 44, 40),
    ('CP', 'Baby corner', 4, 54, 44, 38),
    ('CP', 'Snack cupboard', 52, 54, 44, 38),
    ('OO', 'Outreach supply shelf', 4, 6, 92, 40),
    ('OO', 'Welcome bag table', 4, 54, 92, 38);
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
    ('Bedding sets', '', 'ST', 'Bedding and linens'),
    ('Towels', '', 'ST', 'Bedding and linens'),
    ('Kitchen starter kits', '', 'ST', 'Kitchen starter kits'),
    ('Small appliances', '', 'ST', 'Kitchen starter kits'),
    ('Shampoo and conditioner', '', 'ST', 'Toiletry shelves'),
    ('Feminine hygiene products', '', 'ST', 'Toiletry shelves'),
    ('Dog food', '', 'ST', 'Pet supplies'),
    ('Cat litter', '', 'ST', 'Pet supplies'),
    ('Winter coats', 'Women', 'CL', 'Coats and boots'),
    ('Winter coats', 'Children', 'CL', 'Coats and boots'),
    ('Winter boots', 'Women', 'CL', 'Coats and boots'),
    ('Tops and pants', '', 'CL', 'Everyday clothing'),
    ('Pajamas', '', 'CL', 'Pajamas'),
    ('Backpacks', '', 'CL', 'Backpacks and bags'),
    ('Canned soup', '', 'PK', 'Dry pantry'),
    ('Pasta', '', 'PK', 'Dry pantry'),
    ('Lasagna', '', 'PK', 'Fridge'),
    ('Chicken and rice', '', 'PK', 'Freezer'),
    ('Toys and games', '', 'CP', 'Toys and games'),
    ('Children''s books', '', 'CP', 'Books and crafts'),
    ('Baby wipes', '', 'CP', 'Baby corner'),
    ('Diapers', 'Size 3', 'CP', 'Baby corner'),
    ('Fruit cups', '', 'CP', 'Snack cupboard'),
    ('Welcome bags', '', 'OO', 'Welcome bag table'),
    ('Deodorant', '', 'OO', 'Outreach supply shelf');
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
    ('school', 'Maple Street School (example)', 'organizer'),
    ('church', 'Westside Community Church (example)', 'organizer'),
    ('rotary', 'Guelph Rotary Club (example)', 'organizer'),
    ('student', 'Guelph Collegiate Student Council (example)', 'organizer'),
    ('union', 'Local Union Women''s Committee (example)', 'organizer'),
    ('pharmacy', 'Corner Pharmacy (example)', 'donor'),
    ('credit', 'Downtown Credit Union (example)', 'donor'),
    ('dental', 'Riverside Dental Office (example)', 'donor'),
    ('vet', 'Wellington Veterinary Clinic (example)', 'donor'),
    ('bank', 'Regional Diaper Bank (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('school', 'office@maplestreet.example.org', '519-555-0401', 'Runs the backpack drive every August.'),
    ('church', 'hello@westsidechurch.example.org', '519-555-0402', 'Collects coats and boots after Sunday services.'),
    ('union', 'womens.committee@localunion.example.org', '519-555-0403', 'Collects gifts for children every December.'),
    ('pharmacy', 'manager@cornerpharmacy.example.org', '519-555-0404', 'Keeps a donation bin by the till.'),
    ('vet', 'front.desk@wellingtonvet.example.org', '519-555-0405', 'Donates pet food and carriers.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('bts', 'Back to School Backpack Drive', 'school', '2026-08-17', '2026-09-11', 'closed', 'Backpacks and school supply kits for children starting the school year.', ''),
    ('toil', 'Pamper Pack Toiletry Drive', 'pharmacy', '2026-09-21', '2026-10-30', 'closed', 'Shampoo, soap, feminine hygiene products and toothbrushes for welcome bags.', ''),
    ('coat', 'Warm Coats and Boots Drive', 'church', '2026-10-19', '2026-12-18', 'open', 'Coats, boots, hats and mitts for women and children.', ''),
    ('food', 'Fall Food Drive', 'rotary', '2026-10-26', '2026-11-27', 'open', 'Collection boxes at the Rotary meetings and the credit union.', ''),
    ('hol', 'Holiday Gifts for Kids Drive', 'union', '2026-11-09', '2026-12-11', 'open', 'New toys, games and books so every child has a gift.', 'Children''s Program'),
    ('dia', 'Diaper Dash', 'student', '2027-01-11', '2027-02-05', 'planned', 'Students collect diapers and wipes for families.', 'Children''s Program')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('bts', 'CL'),
    ('bts', 'CP'),
    ('toil', 'ST'),
    ('toil', 'OO'),
    ('coat', 'CL'),
    ('food', 'PK'),
    ('hol', 'CP'),
    ('dia', 'CP')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('bts', 'Backpacks', '', 80),
    ('toil', 'Shampoo and conditioner', '', 150),
    ('toil', 'Feminine hygiene products', '', 120),
    ('toil', 'Toothpaste and toothbrushes', '', 100),
    ('coat', 'Winter coats', 'Women', 100),
    ('coat', 'Winter coats', 'Children', 90),
    ('coat', 'Winter boots', 'Children', 45),
    ('food', 'Canned soup', '', 250),
    ('food', 'Canned vegetables', '', 200),
    ('food', 'Pasta', '', 150),
    ('hol', 'Toys and games', '', 160),
    ('hol', 'Children''s books', '', 120),
    ('dia', 'Diapers', 'Size 3', 60),
    ('dia', 'Diapers', 'Size 4', 80)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('dia', 'Baby supplies', 100, 'packs')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_school', 'bts', 'school', 'Backpacks with school supplies', 60, 'pieces', '2026-09-03'),
    ('p_pharm', 'toil', 'pharmacy', 'Toiletries from the store donation bin', 60, 'kits', '2026-10-05'),
    ('p_church', 'coat', 'church', 'Women''s winter coats from the congregation', 40, 'pieces', '2026-11-02'),
    ('p_credit', 'food', 'credit', 'Pasta from the staff food drive', 60, 'packages', '2026-11-09'),
    ('p_rotary', 'food', 'rotary', 'Canned soup and vegetables from club members', 150, 'cans', '2026-11-27'),
    ('p_union', 'hol', 'union', 'Gifts for children aged 3 to 12', 120, 'pieces', '2026-12-04'),
    ('p_church2', 'coat', 'church', 'Children''s coats and boots', 50, 'pieces', '2026-12-05'),
    ('p_dental', 'hol', 'dental', 'Toothbrush stocking stuffers', 100, 'pieces', '2026-12-02'),
    ('p_vet', 'food', 'vet', 'Pet food and carriers for families with pets', 15, 'items', '2026-12-08')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('school', 'bts', '2026-09-18', 'Thank Maple Street School for the Back to School Backpack Drive', 'done', '2026-09-18 15:00'),
    ('pharmacy', 'toil', '2026-10-30', 'Thank Corner Pharmacy and share the Pamper Pack total', 'done', '2026-10-30 10:30'),
    ('rotary', 'food', '2026-11-30', 'Thank the Rotary Club and share the Fall Food Drive total', 'open', null),
    ('church', 'coat', '2026-11-20', 'Thank Westside Community Church for the coats', 'open', null),
    ('union', 'hol', '2026-11-25', 'Confirm the gift drop-off day with the union committee', 'open', null),
    ('vet', null, '2026-12-01', 'Ask Wellington Veterinary Clinic about a regular pet food donation', 'open', null),
    ('school', null, '2027-08-10', 'Plan next year''s backpack drive with Maple Street School', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values
    ('Winter coats', 'Children', 'urgent', 40, true, 'open', 'Sizes 6 to 12 are almost gone'),
    ('Pajamas', '', 'urgent', 60, true, 'open', 'Needed for every new arrival'),
    ('Feminine hygiene products', '', 'urgent', 80, true, 'open', 'Below the amount we keep'),
    ('Diapers', 'Size 3', 'urgent', 40, true, 'open', null),
    ('Kitchen starter kits', '', 'normal', 12, false, 'open', 'For families moving into second-stage housing'),
    ('Cat litter', '', 'low', 15, false, 'open', null),
    ('Backpacks', '', 'low', 40, false, 'resolved', 'Filled by the Back to School drive')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history (Aug 24 to Nov 16): pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_school', 'Backpacks', '', 'CL', 60, 1),
    ('p_pharm', 'Shampoo and conditioner', '', 'ST', 60, 6),
    ('p_church', 'Winter coats', 'Women', 'CL', 40, 10),
    ('p_credit', 'Pasta', '', 'PK', 60, 11);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('bts', 0, 3),
    ('toil', 4, 9),
    ('coat', 8, 12),
    ('food', 9, 12),
    ('hol', 11, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('hyg', 'Toiletry donations', 'Given out: toiletries and welcome bags'),
    ('cloth', 'Clothing donations', 'Given out: clothing'),
    ('home', 'Household donations for move-ins', 'Given out: household goods for move-ins'),
    ('food', 'Food donations', 'Weekly pantry and meals'),
    ('meals', 'Meals from volunteers', 'Meals served at the shelter'),
    ('pets', 'Pet supplies', 'Given out: pet supplies'),
    ('kids', 'Children''s program supplies', 'Given out: children''s program');

  perform setseed(0.61);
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
