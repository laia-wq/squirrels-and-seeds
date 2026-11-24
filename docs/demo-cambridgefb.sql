-- DEMO ONLY. Builds (or rebuilds) the private example organization "Cambridge Food Bank (demo)" with a full set of made-up data, so every screen
-- has something to show: a food bank's warehouse, drives run by community organizers who register online, pickups from workplaces and schools, warehouse needs tied to upcoming drives, and a fresh food share program with dated food.
-- Sign in with laia.lehmanngimenez+cambridgefb@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'Cambridge Food Bank (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('Cambridge Food Bank (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+cambridgefb@gmail.com', 'opsmanager@cambridgefoodbank.org']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+cambridgefb@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+cambridgefb@gmail.com', 'admin', 'Laia');
  end if;
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'opsmanager@cambridgefoodbank.org' and revoked_at is null)
     and not exists (select 1 from public.invitations where organization_id = o and lower(email) = 'opsmanager@cambridgefoodbank.org' and accepted_at is null) then
    perform public.invite_member(o, 'opsmanager@cambridgefoodbank.org', 'admin', null);
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('WH', 'Main warehouse'),
    ('CO', 'Cooler'),
    ('FR', 'Freezer'),
    ('HR', 'Hamper packing room'),
    ('DB', 'Drive drop-off bay')) v(code, name) loop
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
    ('Fresh Food Share', 'Rescued grocery food: produce, dairy, bread and frozen meat. Counted separately from drive food')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Food', 'Canned vegetables', '', 'cans', 500, 'WH', 700, 2300, 950, 1.5, 1, 'food', 'food', 'drive', '', 0, false),
    ('Food', 'Canned soup', '', 'cans', 500, 'WH', 800, 2500, 1000, 1.8, 0.9, 'food', 'food', 'drive', '', 0, false),
    ('Food', 'Canned fish', '', 'cans', 250, 'WH', 350, 1200, 380, 2.25, 0.4, 'food', 'food', 'drive', '', 0, false),
    ('Food', 'Canned beans', '', 'cans', 350, 'WH', 450, 1500, 290, 1.6, 1, 'flat', 'thanks', 'drive', '', 0, false),
    ('Food', 'Pasta', '', 'packages', 350, 'WH', 500, 1700, 600, 2, 1.1, 'flat', 'food', 'drive', '', 0, false),
    ('Food', 'Pasta sauce', '', 'jars', 220, 'WH', 300, 950, 340, 3, 1.3, 'flat', '', 'drive', '', 0, false),
    ('Food', 'Rice', '', 'lb', 700, 'WH', 1000, 3600, 1300, 1.4, 1, 'flat', '', 'drive', '', 0, false),
    ('Food', 'Cereal', '', 'boxes', 260, 'WH', 380, 1300, 450, 4.5, 0.8, 'bts', 'bts', 'drive', '', 0, false),
    ('Food', 'Peanut butter', '', 'jars', 220, 'WH', 260, 950, 240, 5, 1.2, 'flat', '', 'drive', '', 0, false),
    ('Food', 'Flour and sugar', '', 'lb', 350, 'WH', 500, 1900, 560, 1.1, 1, 'flat', '', 'drive', '', 0, false),
    ('Food', 'Granola bars', '', 'boxes', 130, 'WH', 180, 800, 230, 5, 0.6, 'bts', 'bts', 'drive', '', 0, false),
    ('Food', 'Potatoes', '', 'lb', 1200, 'CO', 1800, 7500, 2400, 0.9, 1, 'thanks', 'thanks', 'fresh', '', 40, false),
    ('Food', 'Carrots', '', 'lb', 600, 'CO', 900, 4200, 1200, 1.2, 1, 'thanks', 'thanks', 'fresh', '', 21, false),
    ('Food', 'Apples', '', 'lb', 500, 'CO', 700, 3300, 900, 2, 1, 'thanks', 'thanks', 'fresh', '', 14, false),
    ('Food', 'Rescued produce', '', 'lb', 1200, 'CO', 1700, 10000, 2100, 1.6, 1, 'flat', 'fresh', 'fresh', 'Fresh Food Share', 7, false),
    ('Food', 'Milk', '', 'liters', 300, 'CO', 400, 3000, 300, 1.6, 2.2, 'flat', 'fresh', 'fresh', 'Fresh Food Share', 8, false),
    ('Food', 'Yogurt', '', 'cups', 500, 'CO', 650, 4300, 750, 0.8, 0.4, 'flat', '', 'fresh', 'Fresh Food Share', 14, false),
    ('Food', 'Eggs', '', 'dozen', 160, 'CO', 240, 1800, 300, 4, 1.5, 'flat', '', 'fresh', 'Fresh Food Share', 28, false),
    ('Food', 'Bread', '', 'loaves', 300, 'CO', 450, 4000, 560, 3, 1.2, 'flat', 'fresh', 'fresh', 'Fresh Food Share', 5, false),
    ('Food', 'Frozen chicken', '', 'lb', 600, 'FR', 900, 4200, 1100, 4.5, 1, 'flat', '', 'fresh', 'Fresh Food Share', 180, true),
    ('Food', 'Frozen vegetables', '', 'bags', 250, 'FR', 400, 1800, 460, 3.5, 2, 'flat', '', 'fresh', 'Fresh Food Share', 240, true),
    ('Prepared meals', 'Frozen meals from community kitchens', '', 'portions', 120, 'FR', 200, 1500, 250, 4, 1, 'flat', '', 'fresh', 'Fresh Food Share', 120, true),
    ('Hygiene supplies', 'Shampoo and soap', '', 'kits', 160, 'HR', 240, 750, 310, 7, 1, 'flat', '', 'care', '', 0, false),
    ('Hygiene supplies', 'Toothpaste and toothbrushes', '', 'kits', 160, 'HR', 240, 680, 330, 4.5, 0.5, 'flat', '', 'care', '', 0, false),
    ('Hygiene supplies', 'Feminine hygiene products', '', 'packs', 120, 'HR', 160, 560, 95, 6.5, 0.5, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Laundry detergent', '', 'bottles', 80, 'HR', 120, 420, 150, 12, 4, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Toilet paper and paper towel', '', 'packs', 160, 'HR', 240, 760, 280, 12, 4, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Cleaning supplies', '', 'kits', 80, 'HR', 120, 380, 160, 12, 3, 'flat', '', 'care', '', 0, false),
    ('Clothing', 'Winter coats', 'Adult', 'pieces', 60, 'DB', 80, 320, 115, 40, 2.5, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter coats', 'Child', 'pieces', 60, 'DB', 70, 280, 45, 35, 2, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Hats and mitts', '', 'pieces', 120, 'DB', 160, 520, 210, 8, 0.3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Baby supplies', 'Baby food pouches', '', 'pouches', 240, 'HR', 320, 1300, 430, 1.5, 0.2, 'flat', '', 'baby', '', 240, false),
    ('Baby supplies', 'Baby wipes', '', 'packs', 100, 'HR', 150, 600, 190, 4, 0.9, 'flat', '', 'baby', '', 0, false),
    ('Diapers', 'Diapers', 'Size 3', 'packages', 80, 'HR', 120, 440, 55, 25, 2.5, 'flat', '', 'baby', '', 0, false),
    ('Diapers', 'Diapers', 'Size 4', 'packages', 80, 'HR', 120, 470, 170, 25, 2.5, 'flat', '', 'baby', '', 0, false),
    ('Formula', 'Formula', 'Infant', 'cans', 80, 'HR', 120, 400, 130, 22, 1.8, 'flat', '', 'baby', '', 300, false),
    ('Animal care', 'Dog food', '', 'bags', 30, 'WH', 50, 170, 65, 30, 15, 'flat', '', 'pets', '', 0, false),
    ('Animal care', 'Cat food', '', 'cans', 160, 'WH', 240, 760, 280, 1.5, 0.4, 'flat', '', 'pets', '', 0, false);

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
    ('WH', 'Pallet racking A', 4, 6, 44, 40),
    ('WH', 'Pallet racking B', 52, 6, 44, 40),
    ('WH', 'Pet and baby shelves', 4, 54, 44, 38),
    ('WH', 'Receiving table', 52, 54, 44, 38),
    ('CO', 'Produce coolers', 4, 6, 44, 40),
    ('CO', 'Dairy and eggs', 52, 6, 44, 40),
    ('CO', 'Bread racks', 4, 54, 92, 38),
    ('FR', 'Chest freezers', 4, 6, 44, 40),
    ('FR', 'Walk-in freezer', 52, 6, 44, 40),
    ('FR', 'Prepared meals', 4, 54, 92, 38),
    ('HR', 'Hamper line', 4, 6, 44, 40),
    ('HR', 'Hygiene and household', 52, 6, 44, 40),
    ('HR', 'Baby supplies', 4, 54, 92, 38),
    ('DB', 'Drive pickup bay', 4, 6, 44, 40),
    ('DB', 'Clothing racks', 52, 6, 44, 40),
    ('DB', 'Weigh scale', 4, 54, 92, 38);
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
    ('Canned vegetables', '', 'WH', 'Pallet racking A'),
    ('Canned soup', '', 'WH', 'Pallet racking A'),
    ('Pasta', '', 'WH', 'Pallet racking B'),
    ('Rice', '', 'WH', 'Pallet racking B'),
    ('Dog food', '', 'WH', 'Pet and baby shelves'),
    ('Rescued produce', '', 'CO', 'Produce coolers'),
    ('Potatoes', '', 'CO', 'Produce coolers'),
    ('Milk', '', 'CO', 'Dairy and eggs'),
    ('Eggs', '', 'CO', 'Dairy and eggs'),
    ('Bread', '', 'CO', 'Bread racks'),
    ('Frozen chicken', '', 'FR', 'Walk-in freezer'),
    ('Frozen vegetables', '', 'FR', 'Chest freezers'),
    ('Frozen meals from community kitchens', '', 'FR', 'Prepared meals'),
    ('Shampoo and soap', '', 'HR', 'Hygiene and household'),
    ('Diapers', 'Size 3', 'HR', 'Baby supplies'),
    ('Baby wipes', '', 'HR', 'Baby supplies'),
    ('Winter coats', 'Adult', 'DB', 'Clothing racks'),
    ('Hats and mitts', '', 'DB', 'Clothing racks');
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
    ('scouts', 'Galt Scouts Troop (example)', 'organizer'),
    ('chamber', 'Cambridge Business Challenge (example)', 'organizer'),
    ('school', 'Preston High School Student Council (example)', 'organizer'),
    ('rotary', 'Hespeler Rotary Club (example)', 'organizer'),
    ('legion', 'Royal Canadian Legion Branch (example)', 'organizer'),
    ('plant', 'Cambridge Manufacturing Plant (example)', 'organizer'),
    ('church', 'Riverside Community Church (example)', 'organizer'),
    ('grocerA', 'Main Street Grocer (example)', 'donor'),
    ('farm', 'Blair Road Farm (example)', 'donor'),
    ('bakery', 'Galt Bakery (example)', 'donor'),
    ('brewery', 'Grand River Brewing (example)', 'donor'),
    ('network', 'Provincial Food Network (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('scouts', 'leaders@galtscouts.example.org', '519-555-0801', 'Door-to-door food drive each October. Pickup by the troop trailer, Saturdays.'),
    ('chamber', 'challenge@cambridgebusiness.example.org', '519-555-0802', 'Business challenge each November. Registered through Run a Food Drive. Large pallets.'),
    ('school', 'council@prestonhigh.example.org', '519-555-0803', 'Runs a homeroom competition every fall. Pickups Mon to Thu after 3 PM.'),
    ('rotary', 'service@hespelerrotary.example.org', '519-555-0804', 'Meets Tuesdays at noon. Likes a thank-you with the total.'),
    ('plant', 'hr@cambridgeplant.example.org', '519-555-0805', 'Bins at the lunchroom doors. Pickup by appointment.'),
    ('grocerA', 'rescue@mainstreetgrocer.example.org', '519-555-0806', 'Daily rescue pickups for produce, bread and dairy.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('bts', 'Back to School Snack Drive', 'school', '2026-08-17', '2026-09-11', 'closed', 'Cereal and granola bars for school breakfast programs.', ''),
    ('thanks', 'Thanksgiving Harvest Drive', 'rotary', '2026-09-28', '2026-10-16', 'closed', 'Potatoes, carrots, apples and beans for Thanksgiving hampers.', ''),
    ('food', 'Fall Business and Community Food Drive', 'chamber', '2026-10-19', '2026-11-27', 'open', 'Workplace and school bins registered through Run a Food Drive. Pickups booked with each organizer.', ''),
    ('coat', 'Winter Warmth Drive', 'church', '2026-10-26', '2026-12-18', 'open', 'Coats, hats and mitts for families.', ''),
    ('hol', 'Holiday Hamper Drive', 'plant', '2026-12-01', '2026-12-20', 'planned', 'Workplace challenges with a goal in pounds, cans and dollars.', ''),
    ('fresh', 'Fresh Food Partners', 'grocerA', '2026-01-05', '2026-12-31', 'open', 'Daily pickups from partner grocers and farms.', 'Fresh Food Share')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('bts', 'DB'),
    ('thanks', 'DB'),
    ('thanks', 'CO'),
    ('food', 'DB'),
    ('food', 'WH'),
    ('coat', 'DB'),
    ('hol', 'DB'),
    ('hol', 'HR'),
    ('fresh', 'DB'),
    ('fresh', 'CO')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('bts', 'Cereal', '', 400),
    ('bts', 'Granola bars', '', 250),
    ('thanks', 'Potatoes', '', 5000),
    ('thanks', 'Carrots', '', 2500),
    ('thanks', 'Canned beans', '', 800),
    ('food', 'Canned vegetables', '', 1400),
    ('food', 'Canned soup', '', 1400),
    ('food', 'Canned fish', '', 600),
    ('food', 'Pasta', '', 900),
    ('coat', 'Winter coats', 'Adult', 260),
    ('coat', 'Winter coats', 'Child', 220),
    ('coat', 'Hats and mitts', '', 450),
    ('fresh', 'Rescued produce', '', 10000),
    ('fresh', 'Bread', '', 3500),
    ('fresh', 'Milk', '', 2500)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('hol', 'Food', 4500, 'items')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_school0', 'bts', 'school', 'Cereal and granola bars from homeroom bins', 350, 'boxes', '2026-09-08'),
    ('p_farm', 'thanks', 'farm', 'Potatoes and carrots from the harvest', 3500, 'lb', '2026-10-05'),
    ('p_scouts', 'food', 'scouts', 'Door-to-door collection by the troop', 700, 'cans', '2026-11-07'),
    ('p_church', 'coat', 'church', 'Adult winter coats from congregations', 120, 'pieces', '2026-11-13'),
    ('p_chamber', 'food', 'chamber', 'Business challenge: first pallets', 1100, 'cans', '2026-11-20'),
    ('p_legion', 'food', 'legion', 'Legion branch bins', 500, 'cans', '2026-11-27'),
    ('p_plant', 'hol', 'plant', 'Plant lunchroom challenge: pallets of canned goods and pasta', 2200, 'items', '2026-12-11'),
    ('p_brew', 'hol', 'brewery', 'Fund match for the holiday drive', null::int, null, '2026-12-05'),
    ('p_grocerA', 'fresh', 'grocerA', 'Weekly produce and bread pickups', 5000, 'lb', '2026-12-31')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('school', 'bts', '2026-09-18', 'Thank the Preston High student council for the homeroom bins', 'done', '2026-09-18 14:00'),
    ('rotary', 'thanks', '2026-10-23', 'Thank the Hespeler Rotary Club and share the Thanksgiving total in pounds', 'done', '2026-10-23 10:00'),
    ('chamber', 'food', '2026-11-30', 'Share the Fall Business and Community Food Drive total with the organizers', 'open', null),
    ('legion', 'food', '2026-11-25', 'Book the pickup for the Legion branch bins', 'open', null),
    ('plant', 'hol', '2026-11-26', 'Confirm lunchroom bin placement and pickup times for the holiday challenge', 'open', null),
    ('scouts', null, '2027-01-18', 'Ask the Galt Scouts about a spring drive', 'open', null),
    ('school', null, '2027-09-07', 'Plan next year''s back to school drive early', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values
    ('Diapers', 'Size 3', 'urgent', 250, true, 'open', 'The warehouse is down to 55. The Holiday Hamper Drive can fill this'),
    ('Canned beans', '', 'urgent', 500, true, 'open', 'Below the amount we keep. Ask the Legion branch'),
    ('Feminine hygiene products', '', 'normal', 250, false, 'open', null),
    ('Winter coats', 'Child', 'urgent', 180, true, 'open', 'Ask the Winter Warmth Drive organizers for sizes 6 to 12'),
    ('Milk', '', 'normal', 700, false, 'open', 'Rescue pickups are short this month'),
    ('Cereal', '', 'low', 250, false, 'resolved', 'Filled by the Back to School Snack Drive')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history (Aug 24 to Nov 16): pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_school0', 'Granola bars', '', 'WH', 350, 2),
    ('p_farm', 'Potatoes', '', 'CO', 3500, 6),
    ('p_scouts', 'Canned soup', '', 'WH', 700, 10),
    ('p_church', 'Winter coats', 'Adult', 'DB', 120, 11);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('bts', 0, 3),
    ('thanks', 5, 7),
    ('food', 8, 12),
    ('coat', 9, 12),
    ('hol', 11, 12),
    ('fresh', 0, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('drive', 'Food drive pickups', 'Packed into hampers'),
    ('fresh', 'Grocery and farm donations', 'Packed into hampers: fresh'),
    ('care', 'Hygiene and household donations', 'Packed into hampers: hygiene and household'),
    ('cloth', 'Clothing donations', 'Given out: clothing'),
    ('baby', 'Baby supplies', 'Given out: baby supplies'),
    ('pets', 'Pet food', 'Given out: pet food');

  perform setseed(0.63);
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
