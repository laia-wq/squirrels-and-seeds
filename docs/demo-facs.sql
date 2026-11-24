-- DEMO ONLY. Builds (or rebuilds) the private example organization "FACS Foundation (demo)" with a full set of made-up data, so every screen
-- has something to show: donated hygiene products, diapers and formula, building sets, arts and crafts and items for teens, a holiday gift drive, and a teen support program with dated food.
-- Sign in with laia.lehmanngimenez+facs@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'FACS Foundation (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('FACS Foundation (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+facs@gmail.com', 'jullie.pfeffer@facsfoundation.org', 'sarahjane.mcnaughton@facsfoundation.org', 'keke.hu@facsfoundation.org']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+facs@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+facs@gmail.com', 'admin', 'Laia');
  end if;
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'jullie.pfeffer@facsfoundation.org' and revoked_at is null)
     and not exists (select 1 from public.invitations where organization_id = o and lower(email) = 'jullie.pfeffer@facsfoundation.org' and accepted_at is null) then
    perform public.invite_member(o, 'jullie.pfeffer@facsfoundation.org', 'admin', null);
  end if;
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'sarahjane.mcnaughton@facsfoundation.org' and revoked_at is null)
     and not exists (select 1 from public.invitations where organization_id = o and lower(email) = 'sarahjane.mcnaughton@facsfoundation.org' and accepted_at is null) then
    perform public.invite_member(o, 'sarahjane.mcnaughton@facsfoundation.org', 'admin', null);
  end if;
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'keke.hu@facsfoundation.org' and revoked_at is null)
     and not exists (select 1 from public.invitations where organization_id = o and lower(email) = 'keke.hu@facsfoundation.org' and accepted_at is null) then
    perform public.invite_member(o, 'keke.hu@facsfoundation.org', 'admin', null);
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('DW', 'Donations warehouse'),
    ('TR', 'Toy room'),
    ('HB', 'Hygiene and baby room'),
    ('TN', 'Teen room'),
    ('ES', 'Event storage')) v(code, name) loop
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
    ('Teen Support', 'Items and meals for teens and youth. Funded separately, so they are counted separately')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Hygiene supplies', 'Shampoo and body wash', '', 'kits', 60, 'HB', 80, 300, 90, 7, 1, 'flat', 'hyg', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Toothpaste and toothbrushes', '', 'kits', 60, 'HB', 80, 280, 110, 4.5, 0.5, 'flat', 'hyg', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Feminine hygiene products', '', 'packs', 60, 'HB', 70, 260, 40, 6.5, 0.5, 'flat', 'hyg', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Deodorant', '', 'pieces', 50, 'HB', 60, 220, 70, 4.5, 0.3, 'flat', '', 'hyg', '', 0, false),
    ('Hygiene supplies', 'Hygiene kits for families', '', 'kits', 30, 'HB', 40, 160, 24, 18, 2, 'flat', 'hyg', 'hyg', '', 0, false),
    ('Diapers', 'Pampers', 'Size 2', 'packages', 20, 'HB', 30, 120, 48, 26, 2.5, 'flat', 'hyg', 'baby', '', 0, false),
    ('Diapers', 'Pampers', 'Size 3', 'packages', 30, 'HB', 40, 160, 18, 26, 2.5, 'flat', 'hyg', 'baby', '', 0, false),
    ('Diapers', 'Huggies', 'Size 4', 'packages', 30, 'HB', 40, 150, 52, 24, 2.5, 'flat', 'hyg', 'baby', '', 0, false),
    ('Diapers', 'Huggies', 'Size 5', 'packages', 25, 'HB', 30, 130, 14, 24, 2.5, 'flat', 'hyg', 'baby', '', 0, false),
    ('Formula', 'Similac', 'Infant', 'cans', 30, 'HB', 40, 150, 20, 28, 1.8, 'flat', '', 'baby', '', 300, false),
    ('Formula', 'Enfamil', 'Toddler', 'cans', 20, 'HB', 25, 90, 30, 26, 1.8, 'flat', '', 'baby', '', 300, false),
    ('Baby supplies', 'Baby wipes', '', 'packs', 40, 'HB', 60, 200, 80, 4, 0.9, 'flat', 'hyg', 'baby', '', 0, false),
    ('Baby supplies', 'Baby food pouches', '', 'pouches', 80, 'HB', 100, 320, 150, 1.5, 0.2, 'flat', '', 'baby', '', 240, false),
    ('Toys and games', 'Lego and building sets', '', 'sets', 40, 'TR', 60, 260, 38, 30, 2, 'holiday', 'lego', 'toys', '', 0, false),
    ('Toys and games', 'Board games and puzzles', '', 'pieces', 40, 'TR', 60, 220, 70, 15, 1.5, 'holiday', 'hol', 'toys', '', 0, false),
    ('Toys and games', 'Dolls and stuffed animals', '', 'pieces', 40, 'TR', 60, 240, 90, 12, 0.8, 'holiday', 'hol', 'toys', '', 0, false),
    ('Toys and games', 'Outdoor toys and sports gear', '', 'pieces', 20, 'TR', 30, 120, 44, 18, 2, 'flat', '', 'toys', '', 0, false),
    ('Toys and games', 'Books for children', '', 'pieces', 60, 'TR', 90, 360, 140, 6, 0.5, 'holiday', 'hol', 'toys', '', 0, false),
    ('Arts and crafts', 'Art supply kits', '', 'kits', 30, 'TR', 40, 150, 26, 16, 2, 'holiday', 'hol', 'arts', '', 0, false),
    ('Arts and crafts', 'Crayons markers and paper', '', 'boxes', 50, 'TR', 70, 240, 90, 5, 1, 'bts', 'bts', 'arts', '', 0, false),
    ('Arts and crafts', 'Craft kits', '', 'kits', 30, 'TR', 40, 160, 36, 12, 1, 'holiday', '', 'arts', '', 0, false),
    ('School supplies', 'School supply kits', '', 'kits', 60, 'DW', 40, 320, 60, 15, 1, 'bts', 'bts', 'school', '', 0, false),
    ('School supplies', 'Notebooks and binders', '', 'packs', 50, 'DW', 60, 220, 80, 8, 1, 'bts', 'bts', 'school', '', 0, false),
    ('Clothing', 'Backpacks', '', 'pieces', 40, 'DW', 30, 280, 50, 25, 1.5, 'bts', 'bts', 'school', '', 0, false),
    ('Clothing', 'Winter coats', 'Child', 'pieces', 40, 'DW', 50, 200, 26, 35, 2, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter coats', 'Youth', 'pieces', 40, 'DW', 40, 180, 30, 40, 2.5, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Winter boots', '', 'pairs', 30, 'DW', 30, 120, 40, 30, 3, 'winter', 'coat', 'cloth', '', 0, false),
    ('Clothing', 'Pajamas', '', 'pieces', 50, 'DW', 70, 240, 60, 12, 0.6, 'flat', '', 'cloth', '', 0, false),
    ('Household goods', 'Bedding sets', '', 'sets', 20, 'DW', 30, 100, 36, 55, 6, 'flat', '', 'home', '', 0, false),
    ('Household goods', 'Towels', '', 'pieces', 40, 'DW', 60, 160, 80, 8, 1, 'flat', '', 'home', '', 0, false),
    ('Food', 'Granola bars', '', 'boxes', 40, 'ES', 60, 220, 90, 5, 0.6, 'flat', '', 'snack', '', 200, false),
    ('Food', 'Fruit cups and applesauce', '', 'packs', 50, 'ES', 70, 260, 110, 4, 1, 'flat', '', 'snack', '', 270, false),
    ('Animal care', 'Dog food', '', 'bags', 6, 'DW', 8, 24, 10, 30, 15, 'flat', '', 'pets', '', 0, false),
    ('Animal care', 'Cat food', '', 'cans', 30, 'DW', 40, 110, 44, 1.5, 0.4, 'flat', '', 'pets', '', 0, false),
    ('Hygiene supplies', 'Teen hygiene kits', '', 'kits', 30, 'TN', 40, 180, 22, 16, 1.5, 'flat', 'teen', 'teen', 'Teen Support', 0, false),
    ('Clothing', 'Hoodies and sweatshirts', '', 'pieces', 40, 'TN', 50, 200, 56, 20, 1.2, 'winter', 'teen', 'teen', 'Teen Support', 0, false),
    ('Arts and crafts', 'Journals and sketchbooks', '', 'pieces', 30, 'TN', 40, 140, 28, 9, 0.6, 'flat', 'teen', 'teen', 'Teen Support', 0, false),
    ('Household goods', 'Twin bedding sets', '', 'sets', 15, 'TN', 20, 80, 14, 50, 6, 'flat', 'teen', 'teen', 'Teen Support', 0, false),
    ('Food', 'Teen snack boxes', '', 'boxes', 30, 'TN', 40, 220, 34, 12, 3, 'flat', 'teen', 'teen', 'Teen Support', 120, false),
    ('Prepared meals', 'Youth dinners', '', 'portions', 30, 'TN', 40, 260, 44, 6, 1, 'flat', '', 'teen', 'Teen Support', 4, false),
    ('Prepared meals', 'Frozen youth meals', '', 'portions', 40, 'TN', 60, 240, 70, 5, 1, 'flat', '', 'teen', 'Teen Support', 120, true);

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
    ('DW', 'Clothing racks', 4, 6, 44, 40),
    ('DW', 'School supplies', 52, 6, 44, 40),
    ('DW', 'Bedding and towels', 4, 54, 44, 38),
    ('DW', 'Pet corner', 52, 54, 44, 38),
    ('TR', 'Lego and building sets', 4, 6, 44, 40),
    ('TR', 'Games and puzzles', 52, 6, 44, 40),
    ('TR', 'Arts and crafts', 4, 54, 44, 38),
    ('TR', 'Books and outdoor toys', 52, 54, 44, 38),
    ('HB', 'Diapers by size', 4, 6, 44, 40),
    ('HB', 'Formula shelf', 52, 6, 44, 40),
    ('HB', 'Hygiene shelves', 4, 54, 44, 38),
    ('HB', 'Baby feeding', 52, 54, 44, 38),
    ('TN', 'Teen hygiene shelf', 4, 6, 44, 40),
    ('TN', 'Hoodies and clothing', 52, 6, 44, 40),
    ('TN', 'Fridge and freezer', 4, 54, 92, 38),
    ('ES', 'Snack bins', 4, 6, 44, 40),
    ('ES', 'Event supplies', 52, 6, 44, 40);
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
    ('Backpacks', '', 'DW', 'School supplies'),
    ('School supply kits', '', 'DW', 'School supplies'),
    ('Winter coats', 'Child', 'DW', 'Clothing racks'),
    ('Pajamas', '', 'DW', 'Clothing racks'),
    ('Bedding sets', '', 'DW', 'Bedding and towels'),
    ('Dog food', '', 'DW', 'Pet corner'),
    ('Lego and building sets', '', 'TR', 'Lego and building sets'),
    ('Board games and puzzles', '', 'TR', 'Games and puzzles'),
    ('Art supply kits', '', 'TR', 'Arts and crafts'),
    ('Books for children', '', 'TR', 'Books and outdoor toys'),
    ('Pampers', 'Size 3', 'HB', 'Diapers by size'),
    ('Huggies', 'Size 5', 'HB', 'Diapers by size'),
    ('Similac', 'Infant', 'HB', 'Formula shelf'),
    ('Shampoo and body wash', '', 'HB', 'Hygiene shelves'),
    ('Baby wipes', '', 'HB', 'Baby feeding'),
    ('Teen hygiene kits', '', 'TN', 'Teen hygiene shelf'),
    ('Hoodies and sweatshirts', '', 'TN', 'Hoodies and clothing'),
    ('Frozen youth meals', '', 'TN', 'Fridge and freezer'),
    ('Granola bars', '', 'ES', 'Snack bins');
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
    ('school', 'Laurel Heights School (example)', 'organizer'),
    ('insurer', 'Grand River Insurance Staff Giving (example)', 'organizer'),
    ('rotary', 'Kitchener Rotary Club (example)', 'organizer'),
    ('hockey', 'Minor Hockey Association (example)', 'organizer'),
    ('church', 'Queen Street Church Youth (example)', 'organizer'),
    ('toy', 'Playtime Toy Store (example)', 'donor'),
    ('craft', 'Creative Corner Craft Store (example)', 'donor'),
    ('pharmacy', 'Midtown Pharmacy (example)', 'donor'),
    ('credit', 'Community Credit Union (example)', 'donor'),
    ('bank', 'Regional Diaper Bank (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('school', 'office@laurelheights.example.org', '519-555-1101', 'Runs the school supply drive every August.'),
    ('insurer', 'giving@grinsurance.example.org', '519-555-1102', 'Staff giving campaign each November. Likes a thank-you with photos.'),
    ('toy', 'manager@playtimetoys.example.org', '519-555-1103', 'Donates Lego and building sets after the fall sale.'),
    ('craft', 'manager@creativecorner.example.org', '519-555-1104', 'Donates art and craft kits.'),
    ('pharmacy', 'manager@midtownpharmacy.example.org', '519-555-1105', 'Keeps a bin for diapers and hygiene products.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('bts', 'Back to School Supply Drive', 'school', '2026-08-17', '2026-09-11', 'closed', 'School supply kits, backpacks, crayons and notebooks.', ''),
    ('hyg', 'Hygiene and Diaper Drive', 'pharmacy', '2026-09-14', '2026-10-30', 'closed', 'Hygiene products, diapers, wipes and formula. The items we never have enough of.', ''),
    ('lego', 'Building Sets Drive', 'toy', '2026-09-28', '2026-10-30', 'closed', 'Lego and building sets for the holiday gift program.', ''),
    ('coat', 'Winter Coat Drive', 'hockey', '2026-10-26', '2026-12-18', 'open', 'Coats, boots, hats and mitts for children and youth.', ''),
    ('hol', 'Holiday Gift Drive', 'insurer', '2026-11-02', '2026-12-11', 'open', 'New toys, games, books and craft kits so every child has a gift.', ''),
    ('teen', 'Teen Essentials Drive', 'church', '2026-11-09', '2026-12-18', 'open', 'Hygiene kits, hoodies, journals, bedding and snacks for teens.', 'Teen Support')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('bts', 'DW'),
    ('bts', 'TR'),
    ('hyg', 'HB'),
    ('lego', 'TR'),
    ('coat', 'DW'),
    ('hol', 'TR'),
    ('hol', 'ES'),
    ('teen', 'TN')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('bts', 'School supply kits', '', 320),
    ('bts', 'Backpacks', '', 280),
    ('bts', 'Crayons markers and paper', '', 240),
    ('hyg', 'Shampoo and body wash', '', 300),
    ('hyg', 'Pampers', 'Size 3', 160),
    ('hyg', 'Huggies', 'Size 5', 130),
    ('hyg', 'Feminine hygiene products', '', 260),
    ('lego', 'Lego and building sets', '', 260),
    ('coat', 'Winter coats', 'Child', 200),
    ('coat', 'Winter coats', 'Youth', 180),
    ('coat', 'Winter boots', '', 120),
    ('hol', 'Board games and puzzles', '', 220),
    ('hol', 'Dolls and stuffed animals', '', 240),
    ('hol', 'Art supply kits', '', 150),
    ('hol', 'Books for children', '', 360),
    ('teen', 'Teen hygiene kits', '', 180),
    ('teen', 'Hoodies and sweatshirts', '', 200),
    ('teen', 'Twin bedding sets', '', 80),
    ('teen', 'Journals and sketchbooks', '', 140)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('hol', 'Toys and games', 600, 'pieces')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_school', 'bts', 'school', 'School supply kits and backpacks', 200, 'pieces', '2026-09-03'),
    ('p_pharm', 'hyg', 'pharmacy', 'Diapers and hygiene products from the store bin', 80, 'packages', '2026-10-06'),
    ('p_toy', 'lego', 'toy', 'Lego and building sets after the fall sale', 120, 'sets', '2026-10-13'),
    ('p_hockey', 'coat', 'hockey', 'Child coats from the arena bins', 60, 'pieces', '2026-11-06'),
    ('p_insurer', 'hol', 'insurer', 'New toys and games from the staff giving campaign', 200, 'pieces', '2026-12-04'),
    ('p_craft', 'hol', 'craft', 'Art and craft kits', 80, 'kits', '2026-11-27'),
    ('p_church', 'teen', 'church', 'Hoodies and journals from the youth group', 120, 'pieces', '2026-12-02'),
    ('p_credit', 'teen', 'credit', 'Snack boxes for the teen room', 60, 'boxes', '2026-12-08'),
    ('p_rotary', 'hol', 'rotary', 'Books and board games from club members', 150, 'pieces', '2026-12-09')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('school', 'bts', '2026-09-18', 'Thank Laurel Heights School for the supply drive', 'done', '2026-09-18 15:00'),
    ('pharmacy', 'hyg', '2026-10-30', 'Thank Midtown Pharmacy and share the diaper and hygiene totals', 'done', '2026-10-30 11:00'),
    ('toy', 'lego', '2026-11-06', 'Thank Playtime Toys for the building sets', 'done', '2026-11-06 14:00'),
    ('insurer', 'hol', '2026-11-25', 'Confirm the toy pickup date with Grand River Insurance', 'open', null),
    ('craft', 'hol', '2026-11-20', 'Remind Creative Corner about the craft kits', 'open', null),
    ('school', null, '2027-08-10', 'Plan next year''s school supply drive with Laurel Heights', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values
    ('Pampers', 'Size 3', 'urgent', 120, true, 'open', 'Down to 18 packages. We never have enough'),
    ('Huggies', 'Size 5', 'urgent', 100, true, 'open', null),
    ('Feminine hygiene products', '', 'urgent', 180, true, 'open', 'Needed for teens and families'),
    ('Similac', 'Infant', 'urgent', 80, true, 'open', null),
    ('Lego and building sets', '', 'normal', 120, true, 'open', 'Most asked-for gift for ages 6 to 12'),
    ('Teen hygiene kits', '', 'normal', 100, false, 'open', null),
    ('Backpacks', '', 'low', 60, false, 'resolved', 'Filled by the Back to School drive')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history (Aug 24 to Nov 16): pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_school', 'School supply kits', '', 'DW', 200, 2),
    ('p_pharm', 'Pampers', 'Size 3', 'HB', 80, 6),
    ('p_toy', 'Lego and building sets', '', 'TR', 120, 6),
    ('p_hockey', 'Winter coats', 'Child', 'DW', 60, 10);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('bts', 0, 3),
    ('hyg', 3, 8),
    ('lego', 5, 9),
    ('coat', 8, 12),
    ('hol', 9, 12),
    ('teen', 10, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('hyg', 'Hygiene donations', 'Given out: hygiene products'),
    ('baby', 'Baby supplies', 'Given out: baby supplies'),
    ('toys', 'Toys and building sets', 'Given out: toys and gifts'),
    ('arts', 'Arts and crafts', 'Given out: arts and crafts'),
    ('school', 'School supplies', 'Given out: school supplies'),
    ('cloth', 'Clothing donations', 'Given out: clothing'),
    ('home', 'Household donations', 'Given out: household goods'),
    ('snack', 'Snacks and food', 'Given out: snacks and food'),
    ('teen', 'Teen supplies', 'Given out: teen supplies'),
    ('pets', 'Pet food', 'Given out: pet food');

  perform setseed(0.35);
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
