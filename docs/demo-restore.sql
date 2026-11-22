-- DEMO ONLY. Builds (or rebuilds) the private example organization "Habitat ReStore (demo)" with a full set of made-up data, so every screen
-- has something to show: building materials, furniture and appliances moving through four places; a welcome-kit program with dated food and meals.
-- Sign in with laia.lehmanngimenez+restore@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'Habitat ReStore (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('Habitat ReStore (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+restore@gmail.com']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+restore@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+restore@gmail.com', 'admin', 'Laia');
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('SF', 'Waterloo Showroom'),
    ('WH', 'Back Warehouse'),
    ('DD', 'Donation Dock'),
    ('YD', 'Outdoor Yard')) v(code, name) loop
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
    ('Homeowner Welcome Kits and Build Days', 'Kits for new Habitat homeowners and lunches for build days. Funded separately, so it is counted separately')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Building materials', 'Lumber bundles', '', 'bundles', 20, 'YD', 40, 120, 55, 22, 35, 'flat', '', 'build', '', 0, false),
    ('Building materials', 'Plywood sheets', '', 'sheets', 25, 'YD', 30, 110, 42, 28, 45, 'flat', 'contr', 'build', '', 0, false),
    ('Building materials', 'Drywall sheets', '', 'sheets', 30, 'YD', 60, 140, 88, 12, 50, 'flat', 'contr', 'build', '', 0, false),
    ('Building materials', 'Insulation batts', '', 'bundles', 10, 'WH', 12, 45, 14, 30, 20, 'flat', 'contr', 'build', '', 0, false),
    ('Building materials', 'Fasteners and hardware', '', 'boxes', 40, 'SF', 80, 200, 120, 8, 3, 'flat', '', 'build', '', 0, false),
    ('Building materials', 'Bricks and pavers', '', 'pallets', 4, 'YD', 6, 20, 9, 85, 600, 'paint', '', 'build', '', 0, false),
    ('Furniture', 'Sofas', '', 'pieces', 6, 'SF', 10, 55, 12, 120, 90, 'move', 'move', 'furn', '', 0, false),
    ('Furniture', 'Dining tables', '', 'pieces', 5, 'SF', 8, 40, 10, 150, 80, 'flat', '', 'furn', '', 0, false),
    ('Furniture', 'Dining chairs', '', 'pieces', 20, 'SF', 30, 110, 48, 25, 15, 'flat', '', 'furn', '', 0, false),
    ('Furniture', 'Bookshelves', '', 'pieces', 8, 'SF', 12, 60, 18, 45, 40, 'move', 'move', 'furn', '', 0, false),
    ('Furniture', 'Dressers', '', 'pieces', 6, 'SF', 8, 40, 11, 95, 70, 'move', 'move', 'furn', '', 0, false),
    ('Furniture', 'Bed frames', '', 'pieces', 6, 'SF', 7, 35, 9, 70, 60, 'move', 'move', 'furn', '', 0, false),
    ('Furniture', 'Office desks', '', 'pieces', 5, 'SF', 6, 28, 8, 80, 55, 'flat', '', 'furn', '', 0, false),
    ('Appliances', 'Refrigerators', '', 'pieces', 4, 'WH', 6, 30, 3, 250, 180, 'flat', '', 'appl', '', 0, false),
    ('Appliances', 'Stoves and ovens', '', 'pieces', 3, 'WH', 4, 22, 6, 200, 120, 'flat', '', 'appl', '', 0, false),
    ('Appliances', 'Washers', '', 'pieces', 3, 'WH', 5, 20, 4, 220, 150, 'flat', '', 'appl', '', 0, false),
    ('Appliances', 'Dryers', '', 'pieces', 3, 'WH', 4, 18, 3, 180, 110, 'flat', '', 'appl', '', 0, false),
    ('Appliances', 'Dishwashers', '', 'pieces', 3, 'WH', 4, 18, 5, 180, 90, 'flat', '', 'appl', '', 0, false),
    ('Appliances', 'Microwaves', '', 'pieces', 8, 'DD', 12, 50, 15, 35, 30, 'flat', '', 'appl', '', 0, false),
    ('Flooring and tile', 'Ceramic tile', '', 'boxes', 20, 'WH', 40, 130, 52, 24, 30, 'flat', '', 'floor', '', 0, false),
    ('Flooring and tile', 'Hardwood flooring', '', 'boxes', 10, 'WH', 15, 60, 22, 55, 40, 'flat', '', 'floor', '', 0, false),
    ('Flooring and tile', 'Laminate flooring', '', 'boxes', 12, 'WH', 18, 70, 28, 40, 35, 'flat', '', 'floor', '', 0, false),
    ('Paint and finishes', 'Interior paint', '', 'gallons', 40, 'WH', 80, 260, 140, 14, 10, 'paint', 'paint', 'paint', '', 0, false),
    ('Paint and finishes', 'Exterior paint', '', 'gallons', 25, 'WH', 40, 140, 60, 16, 10, 'paint', 'paint', 'paint', '', 0, false),
    ('Paint and finishes', 'Stain and sealer', '', 'cans', 20, 'WH', 25, 70, 30, 12, 3, 'paint', 'paint', 'paint', '', 0, false),
    ('Lighting and electrical', 'Light fixtures', '', 'pieces', 25, 'SF', 40, 150, 60, 20, 3, 'holiday', 'light', 'elec', '', 0, false),
    ('Lighting and electrical', 'Ceiling fans', '', 'pieces', 6, 'SF', 8, 25, 9, 45, 7, 'holiday', 'light', 'elec', '', 0, false),
    ('Lighting and electrical', 'Switches and outlets', '', 'boxes', 20, 'DD', 30, 80, 42, 10, 1, 'flat', '', 'elec', '', 0, false),
    ('Lighting and electrical', 'Extension cords', '', 'pieces', 20, 'SF', 25, 60, 31, 8, 1.5, 'flat', '', 'elec', '', 0, false),
    ('Plumbing', 'Faucets', '', 'pieces', 20, 'SF', 30, 90, 41, 25, 3, 'flat', '', 'plumb', '', 0, false),
    ('Plumbing', 'Sinks and vanities', '', 'pieces', 8, 'WH', 10, 40, 12, 110, 45, 'flat', '', 'plumb', '', 0, false),
    ('Plumbing', 'Toilets', '', 'pieces', 6, 'WH', 8, 30, 4, 60, 55, 'flat', '', 'plumb', '', 0, false),
    ('Doors and windows', 'Interior doors', '', 'pieces', 15, 'WH', 25, 80, 34, 40, 40, 'flat', '', 'doors', '', 0, false),
    ('Doors and windows', 'Exterior doors', '', 'pieces', 8, 'WH', 10, 30, 11, 90, 70, 'flat', '', 'doors', '', 0, false),
    ('Doors and windows', 'Windows', '', 'pieces', 10, 'WH', 14, 50, 18, 70, 40, 'flat', '', 'doors', '', 0, false),
    ('Tools', 'Hand tools', '', 'pieces', 30, 'SF', 50, 160, 70, 12, 3, 'flat', '', 'tools', '', 0, false),
    ('Tools', 'Power tools', '', 'pieces', 15, 'SF', 20, 70, 24, 55, 8, 'flat', '', 'tools', '', 0, false),
    ('Food', 'Canned soup', '', 'cans', 60, 'WH', 80, 220, 130, 1.8, 0.9, 'flat', 'kit', 'kit', 'Homeowner Welcome Kits and Build Days', 540, false),
    ('Food', 'Pasta', '', 'packages', 40, 'WH', 55, 150, 90, 2, 1.1, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 365, false),
    ('Food', 'Bread', '', 'loaves', 15, 'WH', 20, 140, 18, 3, 1.2, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 6, false),
    ('Clothing', 'Work gloves', '', 'pairs', 30, 'SF', 40, 120, 55, 8, 0.5, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Clothing', 'Hi-vis vests', '', 'pieces', 15, 'SF', 20, 50, 12, 12, 0.6, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Household goods', 'Starter kitchen sets', '', 'sets', 10, 'WH', 14, 40, 17, 40, 8, 'flat', 'kit', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Household goods', 'Towels', '', 'pieces', 40, 'WH', 60, 120, 75, 8, 1, 'flat', 'kit', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Hygiene supplies', 'Hygiene welcome kits', '', 'kits', 25, 'WH', 30, 90, 38, 12, 1, 'flat', 'kit', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Baby supplies', 'Baby proofing kits', '', 'kits', 10, 'WH', 12, 35, 14, 18, 1.5, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Diapers', 'Diapers', 'Size 4', 'packages', 12, 'WH', 16, 50, 20, 25, 2.5, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Formula', 'Formula', 'Infant', 'cans', 15, 'WH', 20, 60, 18, 22, 1.8, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 300, false),
    ('Animal care', 'Pet bowls and leashes', '', 'kits', 8, 'WH', 10, 30, 9, 15, 1.2, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 0, false),
    ('Prepared meals', 'Build day lunches', '', 'portions', 40, 'WH', 40, 360, 45, 6.5, 1, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 3, false),
    ('Prepared meals', 'Volunteer chili', '', 'portions', 30, 'WH', 40, 180, 52, 4, 1, 'flat', '', 'kit', 'Homeowner Welcome Kits and Build Days', 120, true);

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
    ('SF', 'Furniture floor', 4, 6, 44, 40),
    ('SF', 'Lighting and electrical', 52, 6, 44, 40),
    ('SF', 'Tools wall', 4, 54, 30, 38),
    ('SF', 'Plumbing aisle', 38, 54, 34, 38),
    ('SF', 'Checkout', 76, 54, 20, 38),
    ('WH', 'Appliances', 4, 6, 44, 34),
    ('WH', 'Flooring and tile', 52, 6, 44, 34),
    ('WH', 'Paint room', 4, 44, 28, 48),
    ('WH', 'Doors and windows', 36, 44, 28, 48),
    ('WH', 'Welcome kit shelves', 68, 44, 28, 48),
    ('DD', 'Sorting table', 4, 6, 44, 40),
    ('DD', 'Testing bench', 52, 6, 44, 40),
    ('DD', 'Pickup desk', 4, 54, 44, 38),
    ('DD', 'Pricing station', 52, 54, 44, 38),
    ('YD', 'Lumber rack', 4, 6, 44, 40),
    ('YD', 'Pallets and pavers', 52, 6, 44, 40),
    ('YD', 'Plywood and drywall', 4, 54, 92, 38);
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
    ('Lumber bundles', '', 'YD', 'Lumber rack'),
    ('Plywood sheets', '', 'YD', 'Plywood and drywall'),
    ('Drywall sheets', '', 'YD', 'Plywood and drywall'),
    ('Bricks and pavers', '', 'YD', 'Pallets and pavers'),
    ('Sofas', '', 'SF', 'Furniture floor'),
    ('Dining tables', '', 'SF', 'Furniture floor'),
    ('Dressers', '', 'SF', 'Furniture floor'),
    ('Light fixtures', '', 'SF', 'Lighting and electrical'),
    ('Ceiling fans', '', 'SF', 'Lighting and electrical'),
    ('Faucets', '', 'SF', 'Plumbing aisle'),
    ('Hand tools', '', 'SF', 'Tools wall'),
    ('Power tools', '', 'SF', 'Tools wall'),
    ('Refrigerators', '', 'WH', 'Appliances'),
    ('Stoves and ovens', '', 'WH', 'Appliances'),
    ('Ceramic tile', '', 'WH', 'Flooring and tile'),
    ('Interior paint', '', 'WH', 'Paint room'),
    ('Interior doors', '', 'WH', 'Doors and windows'),
    ('Hygiene welcome kits', '', 'WH', 'Welcome kit shelves'),
    ('Towels', '', 'WH', 'Welcome kit shelves'),
    ('Build day lunches', '', 'WH', 'Welcome kit shelves'),
    ('Microwaves', '', 'DD', 'Testing bench'),
    ('Switches and outlets', '', 'DD', 'Testing bench');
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
    ('laurier', 'Student Residence Services (example)', 'organizer'),
    ('assoc', 'Waterloo Region Home Builders (example)', 'organizer'),
    ('church', 'Westmount Church Volunteers (example)', 'organizer'),
    ('buildteam', 'Build Crew Lunch Team (example)', 'organizer'),
    ('lighting', 'Bright Ideas Lighting (example)', 'organizer'),
    ('contr', 'Northfield Contractors (example)', 'donor'),
    ('reno', 'Grand Home Renovations (example)', 'donor'),
    ('kitchen', 'Kitchen and Bath Showroom (example)', 'donor'),
    ('hardware', 'Uptown Hardware (example)', 'donor'),
    ('bank', 'Regional Furniture Bank (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('laurier', 'moveout@residences.example.org', '519-555-0201', 'Runs the move-out collection every August. Best reached mornings.'),
    ('assoc', 'projects@homebuilders.example.org', '519-555-0202', 'Shares surplus from member job sites.'),
    ('contr', 'dispatch@northfieldcontractors.example.org', '519-555-0203', 'Drops off drywall and plywood on Tuesdays.'),
    ('lighting', 'showroom@brightideas.example.org', '519-555-0204', 'Clears showroom stock every November.'),
    ('hardware', 'manager@uptownhardware.example.org', '519-555-0205', 'Offered work gloves and build-day lunches.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('move', 'Student Move-Out Furniture Drive', 'laurier', '2026-08-17', '2026-09-12', 'closed', 'Sofas, dressers, bookshelves and bed frames collected from student houses at the end of the lease year.', ''),
    ('paint', 'Fall Paint Roundup', 'assoc', '2026-09-14', '2026-10-23', 'closed', 'Partly used paint dropped at the dock on collection Saturdays.', ''),
    ('contr', 'Contractor Surplus Drive', 'assoc', '2026-09-21', '2026-12-11', 'open', 'Leftover drywall, plywood, insulation and flooring from member job sites.', ''),
    ('light', 'Holiday Lighting and Fixtures Drive', 'lighting', '2026-11-02', '2026-12-23', 'open', 'Fixtures and ceiling fans from showroom clearances.', ''),
    ('kit', 'Winter Welcome Kit Drive', 'buildteam', '2026-11-09', '2026-12-18', 'open', 'Towels, kitchen sets, hygiene kits and lunches for new Habitat homeowners and build days.', 'Homeowner Welcome Kits and Build Days')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('move', 'DD'),
    ('move', 'SF'),
    ('paint', 'DD'),
    ('paint', 'WH'),
    ('contr', 'YD'),
    ('contr', 'DD'),
    ('light', 'SF'),
    ('light', 'DD'),
    ('kit', 'WH')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('move', 'Sofas', '', 50),
    ('move', 'Bookshelves', '', 40),
    ('move', 'Dressers', '', 30),
    ('move', 'Bed frames', '', 30),
    ('paint', 'Interior paint', '', 220),
    ('paint', 'Exterior paint', '', 120),
    ('paint', 'Stain and sealer', '', 60),
    ('contr', 'Plywood sheets', '', 90),
    ('contr', 'Drywall sheets', '', 120),
    ('contr', 'Insulation batts', '', 40),
    ('light', 'Light fixtures', '', 100),
    ('light', 'Ceiling fans', '', 20),
    ('kit', 'Canned soup', '', 120),
    ('kit', 'Towels', '', 80),
    ('kit', 'Hygiene welcome kits', '', 60),
    ('kit', 'Starter kitchen sets', '', 25)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('contr', 'Flooring and tile', 100, 'boxes')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_laurier', 'move', 'laurier', 'Sofas, dressers and bed frames from residence move-out', 25, 'pieces', '2026-09-01'),
    ('p_contr', 'contr', 'contr', 'Surplus plywood from job sites', 40, 'sheets', '2026-10-19'),
    ('p_tile', 'contr', 'reno', 'Tile and flooring left over from a renovation', 40, 'boxes', '2026-10-05'),
    ('p_light', 'light', 'kitchen', 'Fixtures from a showroom clearance', 50, 'pieces', '2026-11-12'),
    ('p_drywall', 'contr', 'contr', 'Drywall and insulation from a condo build', 60, 'sheets', '2026-11-27'),
    ('p_fans', 'light', 'kitchen', 'Display fans and fixtures', 20, 'pieces', '2026-12-04'),
    ('p_towels', 'kit', 'church', 'Towels and bedding for welcome kits', 60, 'pieces', '2026-12-05'),
    ('p_lunch', 'kit', 'hardware', 'Build-day lunches sponsored by the hardware store', 120, 'portions', '2026-12-12'),
    ('p_gloves', 'kit', 'hardware', 'Work gloves', 40, 'pairs', '2026-12-01')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('laurier', 'move', '2026-09-19', 'Thank Student Residence Services for the move-out furniture', 'done', '2026-09-19 14:00'),
    ('assoc', 'paint', '2026-10-30', 'Share the Fall Paint Roundup total with the Home Builders', 'done', '2026-10-30 11:00'),
    ('contr', 'contr', '2026-11-24', 'Confirm the drywall pickup date with Northfield Contractors', 'open', null),
    ('lighting', 'light', '2026-11-20', 'Thank Bright Ideas Lighting for the showroom fixtures', 'open', null),
    ('hardware', 'kit', '2026-11-27', 'Ask Uptown Hardware about sponsoring the build-day lunches', 'open', null),
    ('reno', null, '2026-12-02', 'Ask Grand Home Renovations about another tile donation', 'open', null),
    ('laurier', null, '2027-08-09', 'Plan next year''s move-out drive with Student Residence Services', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values
    ('Refrigerators', '', 'urgent', 8, true, 'open', 'Down to 3, and they sell the week they arrive'),
    ('Toilets', '', 'urgent', 12, true, 'open', 'Only 4 left'),
    ('Dining chairs', '', 'normal', 40, true, 'open', null),
    ('Interior paint', '', 'normal', 60, false, 'open', null),
    ('Hi-vis vests', '', 'normal', 20, false, 'open', 'For the build days'),
    ('Formula', 'Infant', 'normal', 20, true, 'open', null),
    ('Bricks and pavers', '', 'low', 5, false, 'resolved', 'Filled by a landscaping donation')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history (Aug 24 to Nov 16): pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_laurier', 'Sofas', '', 'SF', 25, 1),
    ('p_contr', 'Plywood sheets', '', 'YD', 40, 8),
    ('p_tile', 'Ceramic tile', '', 'WH', 40, 6),
    ('p_light', 'Light fixtures', '', 'SF', 50, 11);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('move', 0, 3),
    ('paint', 3, 7),
    ('contr', 4, 12),
    ('light', 10, 12),
    ('kit', 11, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('build', 'Contractor and builder drop-off', 'Sold: building materials'),
    ('furn', 'Furniture donations and pickups', 'Sold: furniture'),
    ('appl', 'Appliance donations (checked at the testing bench)', 'Sold: appliances'),
    ('floor', 'Flooring and tile drop-off', 'Sold: flooring and tile'),
    ('paint', 'Paint drop-off', 'Sold: paint and finishes'),
    ('elec', 'Lighting and electrical drop-off', 'Sold: lighting and electrical'),
    ('plumb', 'Plumbing fixtures drop-off', 'Sold: plumbing'),
    ('doors', 'Doors and windows drop-off', 'Sold: doors and windows'),
    ('tools', 'Tool donations', 'Sold: tools'),
    ('kit', 'Welcome kit and build day supplies', 'Given out: welcome kits and build days');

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
