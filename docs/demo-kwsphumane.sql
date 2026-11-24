-- DEMO ONLY. Builds (or rebuilds) the private example organization "KW & SP Humane Society (demo)" with a full set of made-up data, so every screen
-- has something to show: two animal centres' donated supplies, pet food and bedding drives run by schools and businesses, events with donation tables, and a foster program with dated food.
-- Sign in with laia.lehmanngimenez+humane@gmail.com (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = 'KW & SP Humane Society (demo)' and (not demo_public);
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization('KW & SP Humane Society (demo)', 'Laia');
  end if;
  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array['laia.lehmanngimenez@gmail.com', 'laia.lehmanngimenez+humane@gmail.com', 'emma.speller@kwsphumane.ca']::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'laia.lehmanngimenez+humane@gmail.com' and revoked_at is null) then
    perform public.invite_member(o, 'laia.lehmanngimenez+humane@gmail.com', 'admin', 'Laia');
  end if;
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = 'emma.speller@kwsphumane.ca' and revoked_at is null)
     and not exists (select 1 from public.invitations where organization_id = o and lower(email) = 'emma.speller@kwsphumane.ca' and accepted_at is null) then
    perform public.invite_member(o, 'emma.speller@kwsphumane.ca', 'admin', null);
  end if;

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ('KW', 'Kitchener supply room'),
    ('KC', 'Kitchener cold storage'),
    ('SP', 'Stratford supply room'),
    ('FS', 'Foster supply closet'),
    ('RC', 'Reception donation table')) v(code, name) loop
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
    ('Foster Program', 'Supplies for animals in foster homes. Funded separately, so they are counted separately')) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ('Animal care', 'Dry dog food', '', 'bags', 20, 'KW', 30, 120, 44, 40, 15, 'food', 'food', 'pfood', '', 0, false),
    ('Animal care', 'Dry cat food', '', 'bags', 20, 'KW', 30, 140, 38, 28, 8, 'food', 'food', 'pfood', '', 0, false),
    ('Animal care', 'Canned dog food', '', 'cans', 80, 'KW', 120, 520, 150, 2.5, 1.2, 'food', 'food', 'pfood', '', 540, false),
    ('Animal care', 'Canned cat food', '', 'cans', 120, 'KW', 180, 780, 210, 1.5, 0.4, 'food', 'food', 'pfood', '', 540, false),
    ('Animal care', 'Puppy and kitten food', '', 'bags', 12, 'SP', 18, 70, 14, 30, 6, 'flat', 'kit', 'pfood', '', 0, false),
    ('Animal care', 'Dog treats', '', 'bags', 30, 'SP', 45, 190, 60, 9, 1, 'flat', 'food', 'pfood', '', 300, false),
    ('Animal care', 'Cat treats', '', 'bags', 30, 'SP', 40, 160, 52, 6, 0.5, 'flat', '', 'pfood', '', 300, false),
    ('Animal care', 'Cat litter', '', 'bags', 25, 'KW', 40, 190, 31, 15, 10, 'flat', 'food', 'care', '', 0, false),
    ('Animal care', 'Dog toys', '', 'pieces', 40, 'SP', 60, 240, 80, 8, 0.5, 'holiday', 'wish', 'toys', '', 0, false),
    ('Animal care', 'Cat toys and scratchers', '', 'pieces', 40, 'SP', 60, 220, 70, 6, 0.4, 'holiday', 'wish', 'toys', '', 0, false),
    ('Animal care', 'Leashes and collars', '', 'pieces', 20, 'KW', 30, 100, 36, 14, 0.6, 'flat', '', 'toys', '', 0, false),
    ('Animal care', 'Pet carriers', '', 'pieces', 6, 'KW', 8, 30, 7, 45, 6, 'flat', '', 'toys', '', 0, false),
    ('Household goods', 'Towels', '', 'pieces', 120, 'KW', 180, 900, 260, 8, 1, 'winter', 'towel', 'bed', '', 0, false),
    ('Household goods', 'Blankets', '', 'pieces', 80, 'KW', 120, 620, 150, 15, 2, 'winter', 'towel', 'bed', '', 0, false),
    ('Household goods', 'Pet beds', '', 'pieces', 20, 'SP', 30, 110, 24, 35, 3, 'winter', 'towel', 'bed', '', 0, false),
    ('Household goods', 'Bleach and disinfectant', '', 'bottles', 30, 'KW', 45, 160, 52, 9, 4, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Laundry detergent', '', 'bottles', 20, 'KW', 30, 110, 24, 12, 4, 'flat', '', 'care', '', 0, false),
    ('Household goods', 'Paper towels and garbage bags', '', 'packs', 40, 'KW', 60, 230, 85, 12, 3, 'flat', '', 'care', '', 0, false),
    ('Hygiene supplies', 'Pet shampoo', '', 'bottles', 20, 'SP', 30, 90, 36, 11, 1, 'flat', '', 'care', '', 0, false),
    ('Hygiene supplies', 'Disposable gloves', '', 'boxes', 30, 'KW', 45, 130, 18, 14, 0.8, 'flat', '', 'med', '', 0, false),
    ('Hygiene supplies', 'Hand sanitizer', '', 'bottles', 20, 'KW', 30, 90, 40, 6, 1, 'flat', '', 'care', '', 0, false),
    ('Baby supplies', 'Nursing bottles for kittens and puppies', '', 'pieces', 20, 'FS', 30, 80, 26, 7, 0.2, 'flat', '', 'fost', 'Foster Program', 0, false),
    ('Baby supplies', 'Heating pads', '', 'pieces', 10, 'FS', 14, 40, 12, 30, 1.5, 'flat', '', 'fost', 'Foster Program', 0, false),
    ('Diapers', 'Puppy pads', '', 'packs', 30, 'KW', 45, 170, 70, 22, 2, 'flat', 'food', 'care', '', 0, false),
    ('Formula', 'Kitten milk replacer', '', 'cans', 20, 'FS', 30, 130, 22, 24, 1, 'flat', 'kit', 'fost', 'Foster Program', 365, false),
    ('Formula', 'Puppy milk replacer', '', 'cans', 10, 'FS', 14, 50, 15, 28, 1, 'flat', '', 'fost', 'Foster Program', 365, false),
    ('Food', 'Cooked chicken and rice for recovery', '', 'portions', 30, 'KC', 40, 240, 60, 4, 1, 'flat', '', 'med', '', 120, true),
    ('Food', 'Frozen raw pet food', '', 'lb', 60, 'KC', 100, 420, 130, 6, 1, 'flat', '', 'pfood', '', 180, true),
    ('Food', 'Wet food for foster litters', '', 'cans', 80, 'FS', 120, 520, 160, 1.5, 0.4, 'flat', 'kit', 'fost', 'Foster Program', 540, false),
    ('Food', 'Training treats for events', '', 'bags', 15, 'RC', 25, 110, 33, 8, 0.8, 'flat', 'paws', 'event', '', 300, false),
    ('Clothing', 'Winter dog coats', '', 'pieces', 15, 'SP', 20, 80, 25, 28, 0.8, 'winter', 'wish', 'toys', '', 0, false),
    ('Clothing', 'Event volunteer shirts', '', 'pieces', 30, 'RC', 40, 120, 52, 14, 0.5, 'flat', 'paws', 'event', '', 0, false),
    ('Prepared meals', 'Volunteer lunches for event days', '', 'portions', 30, 'KC', 30, 160, 34, 6, 1, 'flat', '', 'event', '', 4, false);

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
    ('KW', 'Food shelves', 4, 6, 44, 40),
    ('KW', 'Bedding and laundry', 52, 6, 44, 40),
    ('KW', 'Cleaning cupboard', 4, 54, 44, 38),
    ('KW', 'Kennel supplies', 52, 54, 44, 38),
    ('KC', 'Fridge', 4, 6, 44, 40),
    ('KC', 'Freezer', 52, 6, 44, 40),
    ('KC', 'Event storage', 4, 54, 92, 38),
    ('SP', 'Food shelves', 4, 6, 44, 40),
    ('SP', 'Toys and enrichment', 52, 6, 44, 40),
    ('SP', 'Beds and coats', 4, 54, 92, 38),
    ('FS', 'Nursery shelf', 4, 6, 44, 40),
    ('FS', 'Foster kits', 52, 6, 44, 40),
    ('FS', 'Foster food', 4, 54, 92, 38),
    ('RC', 'Drop-off table', 4, 6, 44, 40),
    ('RC', 'Wish list board', 52, 6, 44, 40),
    ('RC', 'Sorting cart', 4, 54, 92, 38);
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
    ('Dry dog food', '', 'KW', 'Food shelves'),
    ('Canned cat food', '', 'KW', 'Food shelves'),
    ('Cat litter', '', 'KW', 'Kennel supplies'),
    ('Towels', '', 'KW', 'Bedding and laundry'),
    ('Blankets', '', 'KW', 'Bedding and laundry'),
    ('Bleach and disinfectant', '', 'KW', 'Cleaning cupboard'),
    ('Frozen raw pet food', '', 'KC', 'Freezer'),
    ('Cooked chicken and rice for recovery', '', 'KC', 'Fridge'),
    ('Dog toys', '', 'SP', 'Toys and enrichment'),
    ('Pet beds', '', 'SP', 'Beds and coats'),
    ('Puppy and kitten food', '', 'SP', 'Food shelves'),
    ('Kitten milk replacer', '', 'FS', 'Nursery shelf'),
    ('Heating pads', '', 'FS', 'Foster kits'),
    ('Wet food for foster litters', '', 'FS', 'Foster food'),
    ('Training treats for events', '', 'RC', 'Drop-off table');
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
    ('school', 'Waterloo Collegiate Leadership Club (example)', 'organizer'),
    ('vet', 'Riverbend Veterinary Clinic (example)', 'organizer'),
    ('credit', 'Community Credit Union (example)', 'organizer'),
    ('mall', 'Market Square Shopping Centre (example)', 'organizer'),
    ('scouts', 'Stratford Girl Guides (example)', 'organizer'),
    ('brewery', 'Grand River Brewing (example)', 'organizer'),
    ('petstore', 'Pawsome Pet Supply (example)', 'donor'),
    ('groomer', 'Happy Tails Grooming (example)', 'donor'),
    ('farm', 'Perth County Feed Mill (example)', 'donor'),
    ('rescue', 'Provincial Animal Welfare Network (example)', 'partner')) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ('school', 'leadership@waterloocollegiate.example.org', '519-555-0901', 'Runs a pet food drive every fall. Pickup at the school office after 3 PM.'),
    ('vet', 'front@riverbendvet.example.org', '519-555-0902', 'Collects towels and blankets in the waiting room. Gives a monthly update to clients.'),
    ('credit', 'community@creditunion.example.org', '519-555-0903', 'Wish list donation boxes at three branches in December.'),
    ('mall', 'events@marketsquare.example.org', '519-555-0904', 'Hosts the Santa Paws photo weekend. Donation table in the food court.'),
    ('petstore', 'owner@pawsomepet.example.org', '519-555-0905', 'Sets aside damaged bags of food and returns. Pickup on Fridays.'),
    ('scouts', 'leaders@stratfordguides.example.org', '519-555-0906', 'Collects towels and treats in the spring and fall.')) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ('kit', 'Kitten Season Shower', 'vet', '2026-08-10', '2026-09-18', 'closed', 'Kitten food, milk replacer and nursery supplies for the busy kitten months.', ''),
    ('towel', 'Towels and Blankets Drive', 'scouts', '2026-09-28', '2026-10-30', 'closed', 'Clean towels and blankets for kennels and cat rooms.', ''),
    ('food', 'Fall Pet Food Drive', 'school', '2026-10-19', '2026-11-27', 'open', 'Collection bins in schools and workplaces. Pickups booked with each organizer.', ''),
    ('wish', 'Holiday Wish List Drive', 'credit', '2026-11-09', '2026-12-18', 'open', 'Toys, treats, beds and winter coats from the wish list board.', ''),
    ('paws', 'Santa Paws Photo Weekend', 'mall', '2026-12-05', '2026-12-06', 'planned', 'Pet photos with Santa. Admission is a donation of pet food, with a fundraising goal.', ''),
    ('foster', 'Foster Care Supply Partners', 'vet', '2026-01-05', '2026-12-31', 'open', 'Ongoing supplies for animals in foster homes.', 'Foster Program')) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ('kit', 'RC'),
    ('kit', 'FS'),
    ('towel', 'RC'),
    ('towel', 'KW'),
    ('food', 'RC'),
    ('food', 'KW'),
    ('food', 'SP'),
    ('wish', 'RC'),
    ('wish', 'SP'),
    ('paws', 'RC'),
    ('foster', 'FS')) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ('kit', 'Puppy and kitten food', '', 60),
    ('kit', 'Kitten milk replacer', '', 100),
    ('kit', 'Wet food for foster litters', '', 400),
    ('towel', 'Towels', '', 700),
    ('towel', 'Blankets', '', 450),
    ('towel', 'Pet beds', '', 90),
    ('food', 'Dry dog food', '', 100),
    ('food', 'Dry cat food', '', 110),
    ('food', 'Canned cat food', '', 600),
    ('food', 'Canned dog food', '', 400),
    ('food', 'Cat litter', '', 150),
    ('wish', 'Dog toys', '', 200),
    ('wish', 'Cat toys and scratchers', '', 180),
    ('wish', 'Winter dog coats', '', 60),
    ('paws', 'Dry dog food', '', 60),
    ('paws', 'Training treats for events', '', 80),
    ('foster', 'Kitten milk replacer', '', 80),
    ('foster', 'Nursing bottles for kittens and puppies', '', 60)) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ('paws', 'Animal care', 200, 'items')) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ('p_vet', 'kit', 'vet', 'Kitten food and milk replacer from clients', 90, 'cans', '2026-09-08'),
    ('p_scouts', 'towel', 'scouts', 'Towels and blankets from the Girl Guides', 400, 'pieces', '2026-10-09'),
    ('p_school', 'food', 'school', 'First school bins of the Fall Pet Food Drive', 300, 'cans', '2026-11-06'),
    ('p_vetb', 'towel', 'vet', 'Towels from the waiting room bin', 250, 'pieces', '2026-10-23'),
    ('p_credit', 'wish', 'credit', 'Wish list boxes from three branches', 160, 'pieces', '2026-11-27'),
    ('p_schoolb', 'food', 'school', 'Second school pickups', 350, 'cans', '2026-11-27'),
    ('p_mall', 'paws', 'mall', 'Pet food collected at the photo weekend', 120, 'bags', '2026-12-08'),
    ('p_brew', 'paws', 'brewery', 'Fund match for the photo weekend', null::int, null, '2026-12-06'),
    ('p_petstore', 'foster', 'petstore', 'Monthly damaged-bag donations for fosters', 60, 'bags', '2026-12-31')) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ('vet', 'kit', '2026-09-25', 'Thank the veterinary clinic and share how many kittens the supplies helped', 'done', '2026-09-25 13:00'),
    ('scouts', 'towel', '2026-11-06', 'Thank the Girl Guides and share the towel and blanket total', 'done', '2026-11-06 11:00'),
    ('school', 'food', '2026-11-30', 'Share the Fall Pet Food Drive total with the leadership club', 'open', null),
    ('credit', 'wish', '2026-11-26', 'Confirm wish list box pickup dates for the three branches', 'open', null),
    ('mall', 'paws', '2026-11-25', 'Confirm the donation table and volunteer shifts for the photo weekend', 'open', null),
    ('vet', null, '2027-01-18', 'Plan the spring kitten shower with the veterinary clinic', 'open', null),
    ('school', null, '2027-09-07', 'Plan next year''s pet food drive early', 'open', null)) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values
    ('Cat litter', '', 'urgent', 100, true, 'open', 'Below the amount we keep. The Fall Pet Food Drive can fill this'),
    ('Disposable gloves', '', 'urgent', 40, true, 'open', 'Stratford is almost out'),
    ('Kitten milk replacer', '', 'urgent', 50, true, 'open', 'Needed for the foster nursery'),
    ('Puppy and kitten food', '', 'normal', 40, false, 'open', 'Ask the veterinary clinic'),
    ('Heating pads', '', 'normal', 15, false, 'open', null),
    ('Towels', '', 'low', 150, false, 'resolved', 'Filled by the Towels and Blankets Drive')) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history (Aug 24 to Nov 16): pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  insert into pq values
    ('p_vet', 'Canned cat food', '', 'KW', 90, 2),
    ('p_scouts', 'Towels', '', 'KW', 400, 7),
    ('p_vetb', 'Blankets', '', 'KW', 250, 9),
    ('p_school', 'Canned dog food', '', 'KW', 300, 10);
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ('kit', 0, 3),
    ('towel', 5, 8),
    ('food', 8, 12),
    ('wish', 10, 12),
    ('paws', 11, 12),
    ('foster', 0, 12);
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ('pfood', 'Pet food donations', 'Used in the kennels and cat rooms'),
    ('care', 'Litter and cleaning donations', 'Used in the kennels and cat rooms: cleaning'),
    ('bed', 'Towels, blankets and bedding', 'Used in the kennels and cat rooms: bedding'),
    ('toys', 'Toys and enrichment', 'Used in the kennels and cat rooms: enrichment'),
    ('med', 'Medical and nursery supplies', 'Used by the clinic and nursery'),
    ('fost', 'Foster supplies', 'Sent out with foster families'),
    ('event', 'Event and fundraiser donations', 'Used at events');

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
