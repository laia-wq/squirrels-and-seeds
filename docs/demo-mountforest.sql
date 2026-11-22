-- DEMO ONLY. Builds (or rebuilds) the private example organization "Mount Forest Community Pantry (demo)" with a full set of made-up data, so every screen
-- has something to show: a rural pantry's weekly hampers, farm harvest donations, a seniors meal program, and fresh food with best-before and frozen dates.
-- Sign in with laia.lehmanngimenez+mountforest@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'Mount Forest Community Pantry (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('Mount Forest Community Pantry (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+mountforest@gmail.com']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+mountforest@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+mountforest@gmail.com', 'admin', 'Laia');
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('PS', 'Pantry shelves'),
    ('FF', 'Fridge and freezers'),
    ('BS', 'Back storage'),
    ('DO', 'Church hall drop-off')) v(code, name) loop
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
    ('Seniors Meal Program', 'Frozen and fresh meals delivered to seniors. Funded separately, so its food is counted separately')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Food', 'Canned soup', '', 'cans', 80, 'PS', 120, 340, 150, 1.8, 0.9, 'food', 'food', 'pantry', '', 0, false),
    ('Food', 'Canned vegetables', '', 'cans', 80, 'PS', 100, 280, 95, 1.5, 1, 'food', 'food', 'pantry', '', 0, false),
    ('Food', 'Canned fruit', '', 'cans', 40, 'PS', 60, 140, 70, 2, 0.9, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Canned beans', '', 'cans', 50, 'PS', 70, 180, 38, 1.6, 1, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Pasta', '', 'packages', 60, 'PS', 90, 220, 120, 2, 1.1, 'flat', 'food', 'pantry', '', 0, false),
    ('Food', 'Pasta sauce', '', 'jars', 40, 'PS', 60, 150, 55, 3, 1.3, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Rice', '', 'bags', 30, 'PS', 40, 100, 52, 6, 4.4, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Cereal', '', 'boxes', 40, 'PS', 60, 150, 85, 4.5, 0.8, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Peanut butter', '', 'jars', 30, 'PS', 40, 110, 34, 5, 1.2, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Flour and sugar', '', 'bags', 20, 'BS', 30, 70, 38, 7, 4.4, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Coffee and tea', '', 'boxes', 20, 'BS', 25, 80, 30, 7, 0.6, 'flat', '', 'pantry', '', 0, false),
    ('Food', 'Potatoes', '', 'lb', 80, 'FF', 150, 600, 210, 0.9, 1, 'bts', 'harv', 'produce', '', 40, false),
    ('Food', 'Carrots', '', 'lb', 50, 'FF', 80, 400, 120, 1.2, 1, 'bts', 'harv', 'produce', '', 21, false),
    ('Food', 'Apples', '', 'lb', 40, 'FF', 50, 380, 60, 2, 1, 'bts', 'harv', 'produce', '', 14, false),
    ('Food', 'Eggs', '', 'dozen', 20, 'FF', 30, 160, 40, 4, 1.5, 'flat', '', 'dairy', '', 28, false),
    ('Food', 'Milk', '', 'liters', 30, 'FF', 40, 240, 22, 1.6, 2.2, 'flat', '', 'dairy', '', 7, false),
    ('Food', 'Bread', '', 'loaves', 20, 'FF', 30, 220, 35, 3, 1.2, 'flat', '', 'dairy', '', 5, false),
    ('Food', 'Ground beef', '', 'lb', 30, 'FF', 40, 180, 36, 6, 1, 'flat', '', 'dairy', '', 180, true),
    ('Hygiene supplies', 'Shampoo and soap', '', 'kits', 30, 'BS', 40, 110, 55, 7, 1, 'flat', '', 'care', '', 0, false),
    ('Hygiene supplies', 'Toothpaste and toothbrushes', '', 'kits', 30, 'BS', 40, 100, 60, 4.5, 0.5, 'flat', '', 'care', '', 0, false),
    ('Hygiene supplies', 'Feminine hygiene products', '', 'packs', 25, 'BS', 30, 80, 20, 6.5, 0.5, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Laundry detergent', '', 'bottles', 20, 'BS', 30, 70, 26, 12, 4, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Cleaning supplies', '', 'kits', 20, 'BS', 30, 70, 36, 12, 3, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Paper towel and toilet paper', '', 'packs', 30, 'BS', 40, 120, 50, 12, 4, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Blankets', '', 'pieces', 10, 'DO', 15, 40, 16, 25, 3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter coats', 'Adult', 'pieces', 15, 'DO', 20, 90, 30, 40, 2.5, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter coats', 'Child', 'pieces', 15, 'DO', 14, 70, 12, 35, 2, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Hats and mitts', '', 'pieces', 30, 'DO', 40, 120, 60, 8, 0.3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Work gloves', '', 'pairs', 20, 'DO', 25, 70, 32, 8, 0.5, 'flat', '', 'cloth', '', 0, false),
    ('Baby supplies', 'Baby wipes', '', 'packs', 20, 'BS', 30, 80, 40, 4, 0.9, 'flat', '', 'baby', '', 0, false),
    ('Baby supplies', 'Baby food pouches', '', 'pouches', 40, 'BS', 60, 160, 80, 1.5, 0.2, 'flat', '', 'baby', '', 240, false),
    ('Diapers', 'Diapers', 'Size 4', 'packages', 12, 'BS', 18, 60, 10, 25, 2.5, 'flat', '', 'baby', '', 0, false),
    ('Diapers', 'Diapers', 'Size 5', 'packages', 12, 'BS', 15, 50, 24, 25, 2.5, 'flat', '', 'baby', '', 0, false),
    ('Formula', 'Formula', 'Infant', 'cans', 15, 'BS', 20, 60, 22, 22, 1.8, 'flat', '', 'baby', '', 300, false),
    ('Animal care', 'Dog food', '', 'bags', 8, 'BS', 10, 30, 14, 30, 15, 'flat', '', 'pets', '', 0, false),
    ('Animal care', 'Cat food', '', 'cans', 40, 'BS', 60, 140, 50, 1.5, 0.4, 'flat', '', 'pets', '', 0, false),
    ('Prepared meals', 'Frozen dinners', '', 'portions', 40, 'FF', 60, 300, 70, 4.5, 1, 'flat', 'seniors', 'seniors', 'Seniors Meal Program', 150, true),
    ('Prepared meals', 'Church casserole', '', 'portions', 20, 'FF', 30, 180, 36, 4, 1, 'flat', 'seniors', 'seniors', 'Seniors Meal Program', 4, false),
    ('Prepared meals', 'Soup for seniors', '', 'portions', 30, 'FF', 40, 240, 52, 3, 1, 'flat', 'seniors', 'seniors', 'Seniors Meal Program', 120, true),
    ('Food', 'Oatmeal packets', '', 'packs', 20, 'PS', 30, 120, 35, 4, 0.6, 'flat', '', 'seniors', 'Seniors Meal Program', 365, false),
    ('Food', 'Nutrition drinks', '', 'packs', 20, 'PS', 25, 100, 18, 14, 3, 'flat', '', 'seniors', 'Seniors Meal Program', 200, false),
    ('Hygiene supplies', 'Adult incontinence products', '', 'packs', 20, 'BS', 25, 90, 17, 14, 2, 'flat', '', 'seniors', 'Seniors Meal Program', 0, false),
    ('Household goods', 'Meal delivery bags', '', 'pieces', 15, 'BS', 20, 50, 30, 3, 0.5, 'flat', '', 'seniors', 'Seniors Meal Program', 0, false);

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
    ('PS', 'Canned goods', 4, 6, 44, 40),
    ('PS', 'Pasta and grains', 52, 6, 44, 40),
    ('PS', 'Breakfast and spreads', 4, 54, 44, 38),
    ('PS', 'Hamper packing table', 52, 54, 44, 38),
    ('FF', 'Fridge', 4, 6, 44, 40),
    ('FF', 'Chest freezer', 52, 6, 44, 40),
    ('FF', 'Produce bins', 4, 54, 92, 38),
    ('BS', 'Hygiene shelves', 4, 6, 44, 40),
    ('BS', 'Household shelves', 52, 6, 44, 40),
    ('BS', 'Baby and pet corner', 4, 54, 44, 38),
    ('BS', 'Seniors meal supplies', 52, 54, 44, 38),
    ('DO', 'Clothing rack', 4, 6, 44, 40),
    ('DO', 'Sorting table', 52, 6, 44, 40),
    ('DO', 'Pickup shelf', 4, 54, 92, 38);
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
    ('Canned soup', '', 'PS', 'Canned goods'),
    ('Canned vegetables', '', 'PS', 'Canned goods'),
    ('Canned beans', '', 'PS', 'Canned goods'),
    ('Pasta', '', 'PS', 'Pasta and grains'),
    ('Rice', '', 'PS', 'Pasta and grains'),
    ('Cereal', '', 'PS', 'Breakfast and spreads'),
    ('Peanut butter', '', 'PS', 'Breakfast and spreads'),
    ('Oatmeal packets', '', 'PS', 'Breakfast and spreads'),
    ('Milk', '', 'FF', 'Fridge'),
    ('Eggs', '', 'FF', 'Fridge'),
    ('Church casserole', '', 'FF', 'Fridge'),
    ('Frozen dinners', '', 'FF', 'Chest freezer'),
    ('Ground beef', '', 'FF', 'Chest freezer'),
    ('Soup for seniors', '', 'FF', 'Chest freezer'),
    ('Potatoes', '', 'FF', 'Produce bins'),
    ('Carrots', '', 'FF', 'Produce bins'),
    ('Apples', '', 'FF', 'Produce bins'),
    ('Shampoo and soap', '', 'BS', 'Hygiene shelves'),
    ('Laundry detergent', '', 'BS', 'Household shelves'),
    ('Diapers', 'Size 4', 'BS', 'Baby and pet corner'),
    ('Dog food', '', 'BS', 'Baby and pet corner'),
    ('Meal delivery bags', '', 'BS', 'Seniors meal supplies'),
    ('Winter coats', 'Adult', 'DO', 'Clothing rack'),
    ('Winter coats', 'Child', 'DO', 'Clothing rack'),
    ('Hats and mitts', '', 'DO', 'Clothing rack');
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
    ('rotary', 'Mount Forest Rotary Club (example)', 'organizer'),
    ('legion', 'Mount Forest Legion Branch (example)', 'organizer'),
    ('church', 'Trinity Church (example)', 'organizer'),
    ('ladies', 'Church Ladies Group (example)', 'organizer'),
    ('school', 'Wellington North High School (example)', 'organizer'),
    ('farm', 'Maple Hill Farms (example)', 'donor'),
    ('grocer', 'Main Street Grocer (example)', 'donor'),
    ('bakery', 'Village Bakery (example)', 'donor'),
    ('credit', 'Community Credit Union (example)', 'donor'),
    ('network', 'County Food Network (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('rotary', 'service@mfrotary.example.org', '519-555-0501', 'Meets Wednesdays at noon.'),
    ('legion', 'branch@mflegion.example.org', '519-555-0502', 'Runs a food drive every October.'),
    ('ladies', 'ladies@trinitychurch.example.org', '519-555-0503', 'Cooks casseroles on the first Saturday of each month.'),
    ('farm', 'office@maplehillfarms.example.org', '519-555-0504', 'Donates potatoes, carrots and squash after harvest.'),
    ('grocer', 'manager@mainstreetgrocer.example.org', '519-555-0505', 'Sets aside bread and dairy close to its date on Thursdays.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('harv', 'Harvest Share', 'rotary', '2026-08-24', '2026-10-02', 'closed', 'Farmers share potatoes, carrots and apples at harvest time.', ''),
    ('food', 'Fall Food Drive', 'legion', '2026-10-19', '2026-11-27', 'open', 'Collection boxes at the Legion, the grocer and the credit union.', ''),
    ('coat', 'Winter Coat Drive', 'church', '2026-10-19', '2026-12-18', 'open', 'Coats, boots, hats, mitts and blankets for the winter.', ''),
    ('seniors', 'Seniors Meal Drive', 'ladies', '2026-11-02', '2026-12-18', 'open', 'Casseroles, soup and frozen dinners for seniors who cannot cook.', 'Seniors Meal Program'),
    ('hol', 'Christmas Hamper Drive', 'school', '2026-12-01', '2026-12-17', 'planned', 'Students and the grocer collect hamper food and treats.', '')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('harv', 'FF'),
    ('harv', 'DO'),
    ('food', 'PS'),
    ('food', 'DO'),
    ('coat', 'DO'),
    ('seniors', 'FF'),
    ('hol', 'PS'),
    ('hol', 'DO')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('harv', 'Potatoes', '', 500),
    ('harv', 'Carrots', '', 300),
    ('harv', 'Apples', '', 250),
    ('food', 'Canned soup', '', 250),
    ('food', 'Canned vegetables', '', 200),
    ('food', 'Pasta', '', 150),
    ('coat', 'Winter coats', 'Adult', 80),
    ('coat', 'Winter coats', 'Child', 60),
    ('coat', 'Blankets', '', 30),
    ('seniors', 'Frozen dinners', '', 200),
    ('seniors', 'Church casserole', '', 100),
    ('seniors', 'Soup for seniors', '', 120)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('hol', 'Food', 300, 'items'),
    ('hol', 'Hygiene supplies', 80, 'kits')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_farm', 'harv', 'farm', 'Potatoes and carrots from the autumn harvest', 250, 'lb', '2026-09-08'),
    ('p_legion', 'food', 'legion', 'Canned goods from the Legion food drive', 100, 'cans', '2026-11-06'),
    ('p_church', 'coat', 'church', 'Winter coats from the congregation', 45, 'pieces', '2026-11-02'),
    ('p_ladies', 'seniors', 'ladies', 'Casseroles from the church ladies group', 60, 'portions', '2026-11-09'),
    ('p_rotary', 'food', 'rotary', 'Canned soup and vegetables from club members', 150, 'cans', '2026-11-27'),
    ('p_farm2', 'seniors', 'farm', 'Squash and potatoes for the seniors meals', 100, 'lb', '2026-11-26'),
    ('p_coat2', 'coat', 'church', 'Children''s coats and boots', 40, 'pieces', '2026-12-05'),
    ('p_grocer', 'hol', 'grocer', 'Turkeys and treats for the hampers', 60, 'items', '2026-12-10'),
    ('p_school', 'hol', 'school', 'Hamper food collected by students', 120, 'items', '2026-12-14')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('rotary', 'harv', '2026-10-09', 'Thank the Rotary Club and the farms for the Harvest Share', 'done', '2026-10-09 12:00'),
    ('legion', 'food', '2026-11-20', 'Thank the Legion for the Fall Food Drive boxes', 'open', null),
    ('church', 'coat', '2026-11-24', 'Thank Trinity Church for the coats', 'open', null),
    ('ladies', 'seniors', '2026-12-01', 'Ask the ladies group for December casseroles', 'open', null),
    ('grocer', 'hol', '2026-11-30', 'Confirm the turkey order with Main Street Grocer', 'open', null),
    ('farm', null, '2027-08-30', 'Plan next year''s Harvest Share with Maple Hill Farms', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values
    ('Canned beans', '', 'urgent', 100, true, 'open', 'Below the amount we keep'),
    ('Winter coats', 'Child', 'urgent', 30, true, 'open', 'Sizes 6 to 12 are almost gone'),
    ('Milk', '', 'normal', 60, true, 'open', 'We run out before Thursday most weeks'),
    ('Adult incontinence products', '', 'urgent', 40, true, 'open', 'For the seniors meal program'),
    ('Diapers', 'Size 4', 'normal', 30, true, 'open', null),
    ('Feminine hygiene products', '', 'normal', 40, false, 'open', null),
    ('Cat food', '', 'low', 60, false, 'open', null),
    ('Potatoes', '', 'low', 100, false, 'resolved', 'Filled by the Harvest Share')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history (Aug 24 to Nov 16): pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_farm', 'Potatoes', '', 'FF', 250, 2),
    ('p_legion', 'Canned soup', '', 'PS', 100, 10),
    ('p_church', 'Winter coats', 'Adult', 'DO', 45, 10),
    ('p_ladies', 'Church casserole', '', 'FF', 60, 11);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('harv', 0, 4),
    ('food', 8, 12),
    ('coat', 8, 12),
    ('seniors', 9, 12),
    ('hol', 11, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('pantry', 'Pantry donations', 'Weekly hampers'),
    ('produce', 'Farm produce', 'Weekly hampers: fresh produce'),
    ('dairy', 'Dairy, eggs and bread', 'Weekly hampers: fresh items'),
    ('care', 'Hygiene and household donations', 'Hamper extras: hygiene and household'),
    ('cloth', 'Clothing donations', 'Given out: clothing'),
    ('baby', 'Baby supplies', 'Given out: baby supplies'),
    ('pets', 'Pet food', 'Given out: pet food'),
    ('seniors', 'Seniors meal program', 'Meals delivered to seniors');

  perform setseed(0.73);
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
