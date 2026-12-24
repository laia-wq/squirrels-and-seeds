-- DEMO ONLY. Builds (or rebuilds) the private example organization "Send'em Off Smiling (demo)" with a full set of made-up data, so every screen
-- has something to show: backpacks and school supplies assembled with sponsors, plus winter clothing and shoes, for children in Kitchener, Waterloo and Cambridge.
-- Sign in with laia.lehmanngimenez+sendemoff@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'Send''em Off Smiling (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('Send''em Off Smiling (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+sendemoff@gmail.com']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+sendemoff@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+sendemoff@gmail.com', 'admin', 'Laia');
  end if;


  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('WH', 'Kitchener warehouse'),
    ('AS', 'Backpack assembly room'),
    ('CA', 'Cambridge pickup depot')) v(code, name) loop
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
    ('Backpack Program', 'Backpacks and school supplies, packed by volunteers and sponsor teams'),
    ('Clothing and Shoes', 'Winter clothing, running shoes and gym clothing for the school year')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Backpacks and lunch gear', 'Backpacks', 'Elementary', 'pieces', 150, 'WH', 300, 1100, 170, 28, 1.5, 'bts', 'bts', 'bag', 'Backpack Program', 0, false),
    ('Backpacks and lunch gear', 'Backpacks', 'Secondary', 'pieces', 80, 'WH', 120, 600, 66, 35, 1.8, 'bts', 'bts', 'bag', 'Backpack Program', 0, false),
    ('Backpacks and lunch gear', 'Assembled backpacks', 'Elementary', 'pieces', 80, 'AS', 60, 900, 120, 75, 4, 'bts', 'bts', 'bag', 'Backpack Program', 0, false),
    ('Backpacks and lunch gear', 'Assembled backpacks', 'Secondary', 'pieces', 40, 'AS', 30, 420, 52, 90, 5, 'bts', 'bts', 'bag', 'Backpack Program', 0, false),
    ('Backpacks and lunch gear', 'Lunch boxes', '', 'pieces', 100, 'WH', 150, 700, 230, 12, 0.8, 'bts', 'bts', 'bag', 'Backpack Program', 0, false),
    ('Backpacks and lunch gear', 'Water bottles', '', 'pieces', 100, 'WH', 120, 650, 190, 6, 0.4, 'bts', 'bts', 'bag', 'Backpack Program', 0, false),
    ('School supplies', 'Pencils and pens', '', 'packs', 200, 'AS', 400, 2400, 540, 4, 0.3, 'bts', 'bts', 'sup', 'Backpack Program', 0, false),
    ('School supplies', 'Notebooks and binders', '', 'pieces', 250, 'AS', 500, 3200, 720, 3.5, 0.8, 'bts', 'sup', 'sup', 'Backpack Program', 0, false),
    ('School supplies', 'Crayons and markers', '', 'packs', 150, 'AS', 260, 1500, 310, 5, 0.5, 'bts', 'bts', 'sup', 'Backpack Program', 0, false),
    ('School supplies', 'Glue scissors and rulers', '', 'kits', 120, 'AS', 200, 1300, 160, 6, 0.6, 'bts', 'sup', 'sup', 'Backpack Program', 0, false),
    ('School supplies', 'Geometry sets and calculators', '', 'pieces', 60, 'AS', 90, 520, 54, 14, 0.5, 'bts', 'sup', 'sup', 'Backpack Program', 0, false),
    ('School supplies', 'Art supplies', '', 'kits', 60, 'AS', 110, 480, 150, 9, 1, 'flat', '', 'sup', 'Backpack Program', 0, false),
    ('Clothing', 'Winter coats', 'Youth', 'pieces', 80, 'WH', 60, 420, 118, 45, 2.5, 'winter', 'coat', 'coat', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Winter coats', 'Child', 'pieces', 80, 'CA', 50, 380, 64, 40, 2, 'winter', 'coat', 'coat', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Snow pants', 'Youth', 'pieces', 60, 'WH', 40, 300, 28, 30, 1.5, 'winter', 'coat', 'coat', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Winter boots', 'Youth', 'pairs', 60, 'WH', 30, 260, 24, 35, 3, 'winter', 'coat', 'coat', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Hats mitts and scarves', '', 'pieces', 150, 'WH', 140, 900, 310, 8, 0.3, 'winter', 'coat', 'coat', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Hoodies and sweaters', '', 'pieces', 100, 'CA', 110, 700, 260, 15, 1.2, 'winter', 'coat', 'coat', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Running shoes', 'Youth', 'pairs', 80, 'WH', 70, 560, 150, 40, 2, 'flat', 'shoes', 'shoe', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Running shoes', 'Child', 'pairs', 80, 'WH', 60, 520, 170, 35, 1.6, 'flat', 'shoes', 'shoe', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Gym clothing', '', 'pieces', 100, 'WH', 120, 640, 190, 12, 0.8, 'bts', '', 'shoe', 'Clothing and Shoes', 0, false),
    ('Clothing', 'Socks and underwear', '', 'packs', 200, 'WH', 260, 1800, 420, 9, 0.4, 'flat', '', 'shoe', 'Clothing and Shoes', 0, false),
    ('Hygiene supplies', 'Toothbrush and toothpaste kits', '', 'kits', 120, 'AS', 180, 900, 260, 4, 0.5, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Hair and body care kits', '', 'kits', 80, 'AS', 110, 520, 95, 7, 1, 'flat', '', 'hyg', '', 0, false),
    ('Food', 'Healthy snacks', '', 'boxes', 60, 'WH', 90, 420, 130, 18, 5, 'flat', '', 'food', '', 240, false),
    ('Food', 'Granola bars', '', 'boxes', 50, 'WH', 70, 300, 40, 14, 2, 'flat', '', 'food', '', 270, false),
    ('Household goods', 'Reusable lunch containers', '', 'pieces', 60, 'WH', 80, 320, 110, 8, 0.5, 'flat', '', 'hh', '', 0, false),
    ('Baby supplies', 'Baby wipes', '', 'packs', 20, 'WH', 30, 110, 45, 4, 0.9, 'flat', '', 'fam', '', 0, false),
    ('Diapers', 'Diapers', 'Size 6', 'packages', 10, 'WH', 16, 70, 22, 25, 2.5, 'flat', '', 'fam', '', 0, false),
    ('Formula', 'Formula', 'Toddler', 'cans', 10, 'WH', 14, 60, 18, 22, 1.8, 'flat', '', 'fam', '', 300, false),
    ('Animal care', 'Dog food', '', 'bags', 8, 'WH', 12, 50, 15, 30, 15, 'flat', '', 'fam', '', 0, false),
    ('Prepared meals', 'Frozen family meals', '', 'portions', 40, 'WH', 60, 300, 110, 6, 1, 'flat', '', 'meal', '', 90, true);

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
    ('WH', 'Coats and winter gear', 4, 6, 44, 40),
    ('WH', 'Shoes and boots', 52, 6, 44, 40),
    ('WH', 'Backpacks and lunch gear', 4, 54, 44, 38),
    ('WH', 'Clothing racks', 52, 54, 44, 38),
    ('AS', 'Supply shelves', 4, 6, 60, 44),
    ('AS', 'Assembly tables', 68, 6, 28, 44),
    ('AS', 'Ready-to-give packs', 4, 58, 92, 34),
    ('CA', 'Coat racks', 4, 6, 92, 40),
    ('CA', 'Pickup table', 4, 54, 92, 38);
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
    ('Backpacks', 'Elementary', 'WH', 'Backpacks and lunch gear'),
    ('Backpacks', 'Secondary', 'WH', 'Backpacks and lunch gear'),
    ('Lunch boxes', '', 'WH', 'Backpacks and lunch gear'),
    ('Winter boots', 'Youth', 'WH', 'Shoes and boots'),
    ('Running shoes', 'Youth', 'WH', 'Shoes and boots'),
    ('Running shoes', 'Child', 'WH', 'Shoes and boots'),
    ('Snow pants', 'Youth', 'WH', 'Coats and winter gear'),
    ('Winter coats', 'Youth', 'WH', 'Coats and winter gear'),
    ('Hats mitts and scarves', '', 'WH', 'Coats and winter gear'),
    ('Socks and underwear', '', 'WH', 'Clothing racks'),
    ('Gym clothing', '', 'WH', 'Clothing racks'),
    ('Pencils and pens', '', 'AS', 'Supply shelves'),
    ('Notebooks and binders', '', 'AS', 'Supply shelves'),
    ('Crayons and markers', '', 'AS', 'Supply shelves'),
    ('Assembled backpacks', 'Elementary', 'AS', 'Ready-to-give packs'),
    ('Assembled backpacks', 'Secondary', 'AS', 'Ready-to-give packs'),
    ('Winter coats', 'Child', 'CA', 'Coat racks'),
    ('Hoodies and sweaters', '', 'CA', 'Coat racks');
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
    ('ins', 'Grand River Insurance Group (example)', 'organizer'),
    ('bank', 'Westmount Credit Union (example)', 'organizer'),
    ('rotary', 'Kitchener Rotary Club (example)', 'organizer'),
    ('parish', 'St. Andrew''s Church (example)', 'organizer'),
    ('school', 'Elementary Teachers Association (example)', 'organizer'),
    ('store', 'Office Supply Warehouse (example)', 'donor'),
    ('shoes', 'Footwear Outlet (example)', 'donor'),
    ('rest', 'Corner Table Restaurant (example)', 'donor'),
    ('agency', 'Family Services Referral Agency (example)', 'partner'),
    ('board', 'School Board Social Work Team (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('ins', 'community@grandriverinsurance.example.org', '519-555-0171', 'Sponsors a backpack-packing day with staff volunteers every September.'),
    ('bank', 'giving@westmountcu.example.org', '519-555-0172', 'Donates school supplies bought in bulk each August.'),
    ('rotary', 'service@kitchenerrotary.example.org', '519-555-0173', 'Collects winter coats at its November meetings.'),
    ('store', 'manager@officesupply.example.org', '519-555-0174', 'Gives discontinued notebooks and binders.'),
    ('shoes', 'community@footwearoutlet.example.org', '519-555-0175', 'Donates youth running shoes each fall.'),
    ('agency', 'referrals@familyservices.example.org', '519-555-0176', 'Refers families who need a backpack or winter clothing.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('bts', 'Back to School Backpack Drive', 'ins', '2026-08-17', '2026-10-09', 'closed', 'Backpacks, lunch gear and supplies for the start of the school year.', 'Backpack Program'),
    ('shoes', 'Fall Shoes and Gym Clothing Drive', 'bank', '2026-10-05', '2026-11-13', 'closed', 'Running shoes and gym clothes so every child can join in at school.', 'Clothing and Shoes'),
    ('coat', 'Winter Coat and Clothing Drive', 'rotary', '2026-11-02', '2027-01-15', 'open', 'Coats, snow pants, boots and mitts for children without them.', 'Clothing and Shoes'),
    ('sup', 'Mid-Year Supplies Drive', 'school', '2026-11-23', '2027-01-22', 'open', 'Notebooks, binders and calculators to restock the January backpacks.', 'Backpack Program'),
    ('next', 'Back to School 2027 Sponsor Drive', 'ins', '2027-06-14', '2027-08-20', 'planned', 'Sponsor teams pack backpacks in August.', 'Backpack Program')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('bts', 'WH'),
    ('bts', 'AS'),
    ('shoes', 'WH'),
    ('coat', 'WH'),
    ('coat', 'CA'),
    ('sup', 'AS'),
    ('next', 'WH'),
    ('next', 'AS')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('bts', 'Backpacks', 'Elementary', 1100),
    ('bts', 'Backpacks', 'Secondary', 600),
    ('bts', 'Lunch boxes', '', 700),
    ('bts', 'Pencils and pens', '', 2400),
    ('shoes', 'Running shoes', 'Youth', 560),
    ('shoes', 'Running shoes', 'Child', 520),
    ('shoes', 'Gym clothing', '', 640),
    ('coat', 'Winter coats', 'Youth', 420),
    ('coat', 'Winter coats', 'Child', 380),
    ('coat', 'Snow pants', 'Youth', 300),
    ('coat', 'Winter boots', 'Youth', 260),
    ('sup', 'Notebooks and binders', '', 3200),
    ('sup', 'Geometry sets and calculators', '', 520),
    ('sup', 'Glue scissors and rulers', '', 1300)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('next', 'Clothing', 600, 'pieces')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_ins', 'bts', 'ins', 'Elementary backpacks from the sponsor packing day', 300, 'pieces', '2026-09-24'),
    ('p_bank', 'bts', 'bank', 'Pencils and pens bought in bulk', 600, 'packs', '2026-10-01'),
    ('p_shoes', 'shoes', 'shoes', 'Youth running shoes', 150, 'pairs', '2026-10-22'),
    ('p_rotary', 'coat', 'rotary', 'Youth winter coats from the club meetings', 120, 'pieces', '2026-11-19'),
    ('p_parish', 'coat', 'parish', 'Knitted hats, mitts and scarves', 200, 'pieces', '2026-12-18'),
    ('p_store', 'sup', 'store', 'Notebooks and binders', 400, 'pieces', '2026-12-21'),
    ('p_school', 'next', 'school', 'Backpacks collected by teachers', 400, 'pieces', '2027-07-15')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('ins', 'bts', '2026-10-12', 'Thank Grand River Insurance for the backpacks and the packing day', 'done', '2026-10-12 14:00'),
    ('bank', 'bts', '2026-10-14', 'Thank Westmount Credit Union for the school supplies', 'done', '2026-10-14 10:00'),
    ('shoes', 'shoes', '2026-11-18', 'Thank Footwear Outlet for the running shoes', 'done', '2026-11-18 11:00'),
    ('rotary', 'coat', '2026-12-09', 'Thank the Rotary Club for the winter coats', 'open', null),
    ('store', 'sup', '2026-12-18', 'Confirm the notebook and binder delivery', 'open', null),
    ('ins', 'next', '2027-05-03', 'Plan next year''s sponsor packing day', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-10-08 12:00' end
  from (values
    ('Winter boots', 'Youth', 'urgent', 60, true, 'open', 'The common sizes run out first'),
    ('Snow pants', 'Youth', 'urgent', 50, true, 'open', null),
    ('Backpacks', 'Secondary', 'normal', 120, true, 'open', 'Teenagers get the fewest donations'),
    ('Geometry sets and calculators', '', 'normal', 80, true, 'open', 'Needed for January backpacks'),
    ('Granola bars', '', 'normal', 40, false, 'open', null),
    ('Lunch boxes', '', 'low', 100, false, 'resolved', 'Filled by the Back to School drive')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history from 2026-09-21: pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_ins', 'Backpacks', 'Elementary', 'WH', 300, 0),
    ('p_bank', 'Pencils and pens', '', 'AS', 600, 1),
    ('p_shoes', 'Running shoes', 'Youth', 'WH', 150, 4),
    ('p_rotary', 'Winter coats', 'Youth', 'WH', 120, 8);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('bts', 0, 2),
    ('shoes', 2, 6),
    ('coat', 6, 12),
    ('sup', 9, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('bag', 'Backpack and lunch gear donations', 'Given out: backpacks and lunch gear'),
    ('sup', 'School supply donations', 'Packed into backpacks'),
    ('coat', 'Winter clothing donations', 'Given out: winter clothing'),
    ('shoe', 'Shoes and gym clothing', 'Given out: shoes and clothing'),
    ('hyg', 'Hygiene kit donations', 'Packed into hampers: hygiene'),
    ('food', 'Snack donations', 'Packed into hampers: snacks'),
    ('hh', 'Household donations', 'Given out: household goods'),
    ('fam', 'Family support donations', 'Given out: family supplies'),
    ('meal', 'Frozen meal donations', 'Given out: holiday hamper meals');

  perform setseed(0.52);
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
          'expires_on', case when rec.shelf > 0 then (date '2026-09-21' + 7 * wn + rec.shelf)::text end,
          'frozen_on', case when rec.frz then (date '2026-09-21' + 7 * wn)::text end,
          'value', jsonb_build_object('status', 'estimated', 'amount', round(rec.qty * rec.price, 2), 'currency', 'CAD',
                                      'method', 'staff_estimate'))),
        party => (select party from plmap where key = rec.pkey), note => (select note from plmap where key = rec.pkey),
        drive => (select drive from plmap where key = rec.pkey), pledge => (select id from plmap where key = rec.pkey),
        complete_pledge => true) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-09-21' + 7 * wn + time '14:00' + random() * interval '2 hours');
    end loop;

    -- weekly drop-offs, one receipt per drive and kind of goods
    -- (up to three receipts per kind of goods, on different days: mostly Tuesday, Thursday and Saturday)
    gi := 0;
    for gr in select distinct eff, wk.grp as g, bk from wk where w = wn and rq > 0 order by eff, g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 1, 1, 2, 3, 3, 3, 4, 5, 5, 6])[1 + floor(random() * 11)::int];
      if wn = 12 then dayoff := least(dayoff, 1); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc_id,
               'expires_on', case when shelf > 0 then (date '2026-09-21' + 7 * wn + dayoff + shelf)::text end,
               'frozen_on', case when frz then (date '2026-09-21' + 7 * wn + dayoff)::text end,
               'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price * (0.8 + random() * 0.4)::numeric, 2),
                                           'currency', 'CAD', 'method', 'staff_estimate')))
        into lines from wk where w = wn and rq > 0 and eff = gr.eff and wk.grp = gr.g and wk.bk = gr.bk;
      did := (select id from dv where code = gr.eff);
      pid := par[1 + floor(power(random(), 1.7) * ndon)::int];
      tid := (public.post_receive(o, gen_random_uuid(), lines, party => pid,
                note => coalesce((select recv from gn where gn.grp = gr.g), 'Weekly drop-off'), drive => did)
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-09-21' + 7 * wn + dayoff + time '09:00' + random() * interval '8 hours');
    end loop;

    -- weekly give-outs, one record per kind of goods
    -- (give-outs happen on different days too: busiest Thursday to Saturday)
    gi := 0;
    for gr in select distinct wk.grp as g, bk from wk where w = wn and ge > 0 order by g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 2, 3, 3, 3, 4, 4, 5, 5, 5, 6, 0])[1 + floor(random() * 12)::int];
      if wn = 12 then dayoff := least(dayoff, 1); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', ge, 'location_id', loc_id))
        into lines from wk where w = wn and ge > 0 and wk.grp = gr.g and wk.bk = gr.bk;
      tid := (public.post_give(o, gen_random_uuid(), lines,
                note => coalesce((select give from gn where gn.grp = gr.g), 'Weekly give-out')) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-09-21' + 7 * wn + dayoff + time '10:00' + random() * interval '8 hours');
    end loop;
  end loop;

  for rec in select id from public.transactions where organization_id = o and kind = 'count' loop
    insert into tx values (rec.id, timestamptz '2026-09-14 10:00' + random() * interval '3 hours');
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
  update public.observations set observed_at = timestamptz '2026-09-14 11:00' + random() * interval '3 hours' where organization_id = o;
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
  select o, v.name from (values ('Elementary backpack'),
    ('Secondary backpack'),
    ('Winter clothing set'),
    ('Gym and shoes set')) v(name);
  insert into public.box_lines (box_id, organization_id, item_id, quantity)
  select b.id, o, s.iid, v.q from (values
    ('Elementary backpack', 'Backpacks', 'Elementary', 1),
    ('Elementary backpack', 'Pencils and pens', '', 2),
    ('Elementary backpack', 'Notebooks and binders', '', 3),
    ('Elementary backpack', 'Crayons and markers', '', 1),
    ('Elementary backpack', 'Glue scissors and rulers', '', 1),
    ('Elementary backpack', 'Lunch boxes', '', 1),
    ('Secondary backpack', 'Backpacks', 'Secondary', 1),
    ('Secondary backpack', 'Pencils and pens', '', 2),
    ('Secondary backpack', 'Notebooks and binders', '', 4),
    ('Secondary backpack', 'Geometry sets and calculators', '', 1),
    ('Secondary backpack', 'Water bottles', '', 1),
    ('Winter clothing set', 'Winter coats', 'Youth', 1),
    ('Winter clothing set', 'Winter boots', 'Youth', 1),
    ('Winter clothing set', 'Hats mitts and scarves', '', 1),
    ('Winter clothing set', 'Socks and underwear', '', 2),
    ('Gym and shoes set', 'Running shoes', 'Youth', 1),
    ('Gym and shoes set', 'Gym clothing', '', 1),
    ('Gym and shoes set', 'Socks and underwear', '', 2)) v(box, n, var, q)
  join public.boxes b on b.organization_id = o and b.name = v.box
  join (select distinct name, variant, iid from stock) s on s.name = v.n and s.variant = v.var;
end $$;
