-- DEMO ONLY. Rebuilds the private "KinBridge" EXAMPLE organization (the one the +kinbridge sign-in belongs to, NOT the real
-- "Kinbridge Community Association") with a full set of made-up data, so every screen has something to show:
--   * all eight item categories (Food, Clothing, Household goods, Hygiene supplies, Baby supplies, Diapers, Formula, Animal care)
--   * the three sites, each with a floor-plan map and named areas, and "where to find it" notes on items
--   * 13 weeks of weekly drop-offs (with estimated values) and give-outs, ending at the stock listed below
--   * four drives (closed, two open, planned) with goals, pledges (some fulfilled) and follow-ups
--   * donors and partners with contact details, open needs, and low-stock items
-- It REPLACES everything in that example organization (items, history, drives, donors), keeping its sites, team and settings.
-- It refuses to run unless the organization's admin is the +kinbridge example account. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; res jsonb;
  km uuid; src uuid; cc uuid;
  p_maple uuid; p_church uuid; p_rotary uuid; p_student uuid; p_hw uuid; p_dental uuid; p_legion uuid; p_credit uuid;
  p_bakery uuid; p_shelter uuid; p_bank uuid;
  d_bts uuid; d_food uuid; d_coat uuid; d_hol uuid;
  pl_maple uuid; pl_church uuid; pl_legion uuid; pl_credit uuid;
  par uuid[]; ndon int;
  wn int; grp record; rec record; gi int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; a record;
begin
  select id into o from public.organizations where name = 'KinBridge' and not demo_public;
  if o is null then raise exception 'KinBridge example organization not found'; end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null order by created_at limit 1;
  if uemail is distinct from 'laia.lehmanngimenez+kinbridge@gmail.com' then
    raise exception 'This is not the +kinbridge example organization, so nothing was changed';
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);

  select id into km from public.locations where organization_id = o and name = 'Kinbridge Main';
  select id into src from public.locations where organization_id = o and name = 'Southwood Resource Centre (SRC)';
  select id into cc from public.locations where organization_id = o and name = 'Christopher Champlain Resource Centre (CCRC)';
  if km is null or src is null or cc is null then raise exception 'The three sites were not found'; end if;
  create temp table locmap (code text, id uuid) on commit drop;
  insert into locmap values ('KM', km), ('SRC', src), ('CC', cc);

  -- 1. Clear what is there (the append-only guards are switched off for this and back on straight after)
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
  delete from public.items where organization_id = o;
  update public.locations set is_collection_point = true where id in (km, src, cc);

  -- 2. Stock: category, item, size/type, unit, minimum, site, opening count, total received, ending count,
  --    value per unit (CAD), weight per unit (lb), when it arrives (season), which drive collects it
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text) on commit drop;
  insert into stock values
    ('Food', 'Canned soup', '', 'cans', 120, 'KM', 150, 260, 190, 1.80, 0.9, 'food', 'food'),
    ('Food', 'Canned vegetables', '', 'cans', 100, 'KM', 140, 220, 95, 1.50, 1.0, 'food', 'food'),
    ('Food', 'Pasta', '', 'packages', 80, 'KM', 90, 160, 120, 2.00, 1.1, 'flat', ''),
    ('Food', 'Rice', '', 'bags', 40, 'CC', 50, 60, 22, 6.00, 4.4, 'flat', ''),
    ('Food', 'Peanut butter', '', 'jars', 50, 'KM', 60, 90, 74, 5.00, 1.2, 'flat', ''),
    ('Food', 'Cereal', '', 'boxes', 60, 'CC', 70, 100, 85, 4.50, 0.8, 'bts', ''),
    ('Food', 'Canned tuna', '', 'cans', 60, 'CC', 80, 130, 50, 2.25, 0.4, 'food', 'food'),
    ('Clothing', 'Winter coats', 'Adult', 'pieces', 15, 'SRC', 20, 70, 38, 40.00, 2.5, 'winter', 'coat'),
    ('Clothing', 'Winter coats', 'Adult', 'pieces', 15, 'KM', 8, 30, 18, 40.00, 2.5, 'winter', 'coat'),
    ('Clothing', 'Winter coats', 'Child', 'pieces', 15, 'SRC', 14, 55, 12, 35.00, 2.0, 'winter', 'coat'),
    ('Clothing', 'Hats and mitts', '', 'pieces', 40, 'KM', 60, 140, 95, 8.00, 0.3, 'winter', 'coat'),
    ('Clothing', 'Winter boots', 'Child', 'pairs', 12, 'CC', 8, 40, 14, 30.00, 1.8, 'winter', 'coat'),
    ('Clothing', 'Socks', '', 'pairs', 50, 'KM', 90, 160, 120, 3.00, 0.2, 'flat', ''),
    ('Clothing', 'Work clothes', 'Youth', 'pieces', 15, 'KM', 22, 40, 18, 20.00, 1.2, 'flat', ''),
    ('Clothing', 'Backpacks', '', 'pieces', 25, 'KM', 20, 120, 40, 25.00, 1.5, 'bts', 'bts'),
    ('Clothing', 'Backpacks', '', 'pieces', 25, 'SRC', 10, 50, 12, 25.00, 1.5, 'bts', 'bts'),
    ('Household goods', 'Bedding sets', '', 'sets', 15, 'CC', 14, 40, 17, 45.00, 6.0, 'flat', ''),
    ('Household goods', 'Towels', '', 'pieces', 40, 'KM', 60, 90, 70, 8.00, 1.0, 'flat', ''),
    ('Household goods', 'Pots and pans', '', 'sets', 10, 'SRC', 12, 24, 9, 40.00, 8.0, 'flat', ''),
    ('Household goods', 'Dishes and cutlery', '', 'sets', 15, 'KM', 20, 35, 22, 25.00, 6.0, 'flat', ''),
    ('Household goods', 'Kettles and small appliances', '', 'pieces', 8, 'SRC', 6, 18, 8, 30.00, 3.0, 'flat', ''),
    ('Household goods', 'Cleaning supplies', '', 'kits', 25, 'KM', 30, 60, 41, 12.00, 3.0, 'flat', ''),
    ('Hygiene supplies', 'Toothpaste and toothbrushes', '', 'kits', 40, 'KM', 60, 100, 55, 4.50, 0.5, 'flat', ''),
    ('Hygiene supplies', 'Shampoo and soap', '', 'kits', 40, 'KM', 55, 110, 32, 7.00, 1.0, 'flat', ''),
    ('Hygiene supplies', 'Feminine hygiene products', '', 'packs', 30, 'KM', 40, 70, 48, 6.50, 0.5, 'flat', ''),
    ('Hygiene supplies', 'Deodorant', '', 'pieces', 30, 'CC', 35, 50, 28, 4.50, 0.3, 'flat', ''),
    ('Baby supplies', 'Baby wipes', '', 'packs', 50, 'KM', 60, 120, 80, 4.00, 0.9, 'flat', ''),
    ('Baby supplies', 'Baby food pouches', '', 'pouches', 100, 'CC', 120, 200, 150, 1.50, 0.2, 'flat', ''),
    ('Baby supplies', 'Baby bottles', '', 'pieces', 12, 'KM', 20, 30, 15, 6.00, 0.3, 'flat', ''),
    ('Baby supplies', 'Baby bottles', '', 'pieces', 12, 'CC', 8, 20, 10, 6.00, 0.3, 'flat', ''),
    ('Diapers', 'Diapers', 'Size 1', 'packages', 20, 'KM', 30, 60, 45, 25.00, 2.5, 'flat', ''),
    ('Diapers', 'Diapers', 'Size 3', 'packages', 25, 'KM', 40, 100, 18, 25.00, 2.5, 'flat', ''),
    ('Diapers', 'Diapers', 'Size 4', 'packages', 25, 'CC', 35, 90, 52, 25.00, 2.5, 'flat', ''),
    ('Diapers', 'Diapers', 'Size 5', 'packages', 20, 'KM', 30, 70, 41, 25.00, 2.5, 'flat', ''),
    ('Diapers', 'Diapers', 'Size 6', 'packages', 15, 'SRC', 12, 40, 9, 25.00, 2.5, 'flat', ''),
    ('Formula', 'Formula', 'Infant', 'cans', 40, 'KM', 60, 110, 42, 22.00, 1.8, 'flat', ''),
    ('Formula', 'Formula', 'Toddler', 'cans', 20, 'CC', 25, 45, 33, 20.00, 1.8, 'flat', ''),
    ('Formula', 'Formula', 'Sensitive', 'cans', 15, 'KM', 12, 30, 11, 28.00, 1.8, 'flat', ''),
    ('Animal care', 'Dog food', '', 'bags', 15, 'SRC', 20, 40, 26, 30.00, 15.0, 'flat', ''),
    ('Animal care', 'Cat food', '', 'cans', 60, 'CC', 90, 160, 120, 1.50, 0.4, 'flat', ''),
    ('Animal care', 'Cat litter', '', 'bags', 10, 'SRC', 12, 25, 8, 15.00, 10.0, 'flat', ''),
    ('Animal care', 'Pet supplies', '', 'pieces', 10, 'SRC', 14, 20, 16, 8.00, 0.5, 'flat', '');

  res := public.import_items(o, (
    select jsonb_agg(jsonb_build_object('category', s.cat, 'name', s.name, 'variant', nullif(s.variant, ''), 'unit', s.unit,
                                        'minimum', s.minimum, 'location', l.name, 'quantity', s.opening))
    from stock s join public.locations l on l.organization_id = o
      and l.id = (select m.id from locmap m where m.code = s.loc)));
  if (res ->> 'ok')::boolean is not true then raise exception 'Import failed: %', res; end if;

  update public.items i set unit_value = s.price, piece_weight = s.wt, piece_weight_unit = 'lb'
    from stock s where i.organization_id = o and i.name = s.name and coalesce(i.attributes ->> 'variant', '') = s.variant;

  -- 3. Maps: a floor plan for each site with named areas, and "where to find it" notes
  create temp table areas (loc text, name text, x numeric, y numeric, w numeric, h numeric) on commit drop;
  insert into areas values
    ('KM', 'Food shelves', 4, 6, 44, 34), ('KM', 'Baby corner', 52, 6, 44, 34), ('KM', 'Hygiene wall', 4, 48, 28, 44),
    ('KM', 'Clothing racks', 36, 48, 34, 44), ('KM', 'Intake table', 74, 48, 22, 44),
    ('SRC', 'Coat rack', 4, 6, 44, 40), ('SRC', 'Household shelves', 52, 6, 44, 40),
    ('SRC', 'Pet and animal care', 4, 54, 44, 38), ('SRC', 'Diaper storage', 52, 54, 44, 38),
    ('CC', 'Food and pantry', 4, 6, 46, 40), ('CC', 'Winter boots', 54, 6, 42, 40), ('CC', 'Bedding', 4, 54, 30, 38),
    ('CC', 'Baby and formula', 38, 54, 36, 38), ('CC', 'Entrance', 78, 54, 18, 38);
  for a in select code, id from locmap loop
    svg := '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#f5f1e6"/>'
        || '<rect x="4" y="4" width="392" height="252" fill="none" stroke="#1f3b2d" stroke-width="3"/>'
        || coalesce((select string_agg(format(
             '<rect x="%s" y="%s" width="%s" height="%s" rx="4" fill="#dfe8d8" stroke="#1f3b2d" stroke-width="1.5"/>'
             || '<text x="%s" y="%s" font-family="sans-serif" font-size="11" fill="#1f3b2d" text-anchor="middle">%s</text>',
             ar.x * 4, ar.y * 2.6, ar.w * 4, ar.h * 2.6, (ar.x + ar.w / 2) * 4, (ar.y + ar.h / 2) * 2.6 + 4, ar.name), '')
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
    ('Canned soup', '', 'KM', 'Food shelves'), ('Canned vegetables', '', 'KM', 'Food shelves'), ('Pasta', '', 'KM', 'Food shelves'),
    ('Peanut butter', '', 'KM', 'Food shelves'), ('Baby wipes', '', 'KM', 'Baby corner'), ('Formula', 'Infant', 'KM', 'Baby corner'),
    ('Diapers', 'Size 1', 'KM', 'Baby corner'), ('Shampoo and soap', '', 'KM', 'Hygiene wall'),
    ('Toothpaste and toothbrushes', '', 'KM', 'Hygiene wall'), ('Hats and mitts', '', 'KM', 'Clothing racks'),
    ('Socks', '', 'KM', 'Clothing racks'), ('Winter coats', 'Child', 'SRC', 'Coat rack'), ('Winter coats', 'Adult', 'SRC', 'Coat rack'),
    ('Pots and pans', '', 'SRC', 'Household shelves'), ('Dog food', '', 'SRC', 'Pet and animal care'),
    ('Cat litter', '', 'SRC', 'Pet and animal care'), ('Diapers', 'Size 6', 'SRC', 'Diaper storage'),
    ('Rice', '', 'CC', 'Food and pantry'), ('Canned tuna', '', 'CC', 'Food and pantry'), ('Winter boots', 'Child', 'CC', 'Winter boots'),
    ('Bedding sets', '', 'CC', 'Bedding'), ('Formula', 'Toddler', 'CC', 'Baby and formula'), ('Diapers', 'Size 4', 'CC', 'Baby and formula');
  for rec in
    select i.id as item_id, lm.id as loc_id, la.id as area_id
    from wh w
    join public.items i on i.organization_id = o and i.name = w.name and coalesce(i.attributes ->> 'variant', '') = w.variant
    join locmap lm on lm.code = w.loc
    join public.location_areas la on la.organization_id = o and la.location_id = lm.id and la.name = w.area
  loop
    perform public.post_observation(o, gen_random_uuid(), jsonb_build_array(jsonb_build_object(
      'item_id', rec.item_id, 'kind', 'where', 'location_id', rec.loc_id, 'area_id', rec.area_id)));
  end loop;

  -- 4. Donors, organizers and partners (made up)
  insert into public.parties (organization_id, name, type) values (o, 'Maple Street School (example)', 'organizer') returning id into p_maple;
  insert into public.parties (organization_id, name, type) values (o, 'Westside Community Church (example)', 'organizer') returning id into p_church;
  insert into public.parties (organization_id, name, type) values (o, 'Cambridge Rotary Club (example)', 'organizer') returning id into p_rotary;
  insert into public.parties (organization_id, name, type) values (o, 'Galt Collegiate Student Council (example)', 'organizer') returning id into p_student;
  insert into public.parties (organization_id, name, type) values (o, 'Grand River Hardware (example)', 'donor') returning id into p_hw;
  insert into public.parties (organization_id, name, type) values (o, 'Hespeler Dental Office (example)', 'donor') returning id into p_dental;
  insert into public.parties (organization_id, name, type) values (o, 'Preston Legion Branch (example)', 'donor') returning id into p_legion;
  insert into public.parties (organization_id, name, type) values (o, 'Riverbank Credit Union (example)', 'donor') returning id into p_credit;
  insert into public.parties (organization_id, name, type) values (o, 'Sunrise Bakery (example)', 'donor') returning id into p_bakery;
  insert into public.parties (organization_id, name, type) values (o, 'Local Animal Shelter (example)', 'partner') returning id into p_shelter;
  insert into public.parties (organization_id, name, type) values (o, 'Regional Diaper Bank (example)', 'partner') returning id into p_bank;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes) values
    (p_maple, o, 'office@maplestreet.example.org', '519-555-0101', 'Runs the backpack drive every August. Best reached before 3 PM.'),
    (p_church, o, 'hello@westsidechurch.example.org', '519-555-0102', 'Collects after Sunday services.'),
    (p_rotary, o, 'service@cambridgerotary.example.org', '519-555-0103', 'Meets Tuesdays at noon.'),
    (p_hw, o, 'owner@grandriverhardware.example.org', '519-555-0104', 'Offered work gloves and winter boots.'),
    (p_legion, o, 'knitters@prestonlegion.example.org', '519-555-0105', 'Knitting circle donates hats and mitts every fall.');
  select array_agg(id order by name) into par from public.parties where organization_id = o and type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 5. Drives with goals, collection points, pledges and follow-ups
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Back to School Backpack Drive', p_maple, date '2026-08-17', date '2026-09-11', 'closed',
          'Filled backpacks collected at the school and after Sunday services.') returning id into d_bts;
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Fall Food Drive', p_rotary, date '2026-10-19', date '2026-11-27', 'open',
          'Collection boxes at the Rotary meetings, the credit union and the dental office.') returning id into d_food;
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Winter Coat and Mitts Drive', p_church, date '2026-10-26', date '2026-12-18', 'open',
          'Coats, hats, mitts and boots for children and adults.') returning id into d_coat;
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Holiday Hamper Drive', p_student, date '2026-12-07', date '2026-12-18', 'planned',
          'Students collect food and diapers for family hampers.') returning id into d_hol;

  insert into public.drive_locations (drive_id, location_id, organization_id) values
    (d_bts, km, o), (d_bts, src, o), (d_food, km, o), (d_food, cc, o), (d_coat, src, o), (d_coat, km, o), (d_hol, km, o);

  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, v.d, i.id, v.q, i.unit
  from (values (d_bts, 'Backpacks', '', 150), (d_food, 'Canned soup', '', 250), (d_food, 'Canned vegetables', '', 200),
               (d_food, 'Canned tuna', '', 150), (d_coat, 'Winter coats', 'Child', 60), (d_coat, 'Winter coats', 'Adult', 90),
               (d_coat, 'Hats and mitts', '', 150), (d_coat, 'Winter boots', 'Child', 40)) v(d, n, var, q)
  join public.items i on i.organization_id = o and i.name = v.n and coalesce(i.attributes ->> 'variant', '') = v.var;
  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, d_hol, c.id, v.q, v.u
  from (values ('Food', 400, 'items'), ('Diapers', 150, 'packages')) v(n, q, u)
  join public.categories c on c.organization_id = o and c.name = v.n;

  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
  values (o, d_bts, p_maple, 'Backpacks filled with school supplies', 80, 'pieces', date '2026-09-04') returning id into pl_maple;
  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
  values (o, d_bts, p_church, 'Backpacks from the congregation', 40, 'pieces', date '2026-08-30') returning id into pl_church;
  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
  values (o, d_coat, p_legion, 'Hats and mitts knitted by members', 50, 'pieces', date '2026-11-06') returning id into pl_legion;
  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
  values (o, d_food, p_credit, 'Pasta from the staff food drive', 60, 'packages', date '2026-11-13') returning id into pl_credit;
  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on) values
    (o, d_food, p_rotary, 'Canned soup and vegetables from club members', 150, 'cans', date '2026-11-27'),
    (o, d_food, p_dental, 'Canned tuna from the office drive', 60, 'cans', date '2026-11-25'),
    (o, d_coat, p_church, 'Adult winter coats', 40, 'pieces', date '2026-12-05'),
    (o, d_coat, p_hw, 'Work gloves and boots', 20, 'pairs', date '2026-12-01'),
    (o, d_hol, p_student, 'Hamper food items', 150, 'items', date '2026-12-14');
  insert into public.pledges (organization_id, drive_id, party_id, description, expected_on)
  values (o, d_hol, p_bakery, 'Baked goods for the hampers', date '2026-12-16');

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at) values
    (o, p_maple, d_bts, date '2026-09-18', 'Thank Maple Street School for the Back to School Backpack Drive', 'done', timestamptz '2026-09-18 15:00'),
    (o, p_rotary, d_food, date '2026-11-30', 'Thank the Rotary Club and share the Fall Food Drive total', 'open', null),
    (o, p_legion, d_coat, date '2026-11-20', 'Thank the Legion knitters for the hats and mitts', 'open', null),
    (o, p_maple, null, date '2027-08-11', 'Plan next year''s Back to School Backpack Drive with Maple Street School', 'open', null),
    (o, p_hw, null, date '2026-11-25', 'Ask Grand River Hardware about a winter boot donation', 'open', null),
    (o, p_dental, d_food, date '2026-11-14', 'Remind Hespeler Dental about the canned tuna pledge', 'open', null);

  -- 6. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, i.id, v.urg, v.q, i.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '2026-09-10 12:00' end
  from (values ('Diapers', 'Size 3', 'urgent', 60, true, 'open', 'Down to 18 packages and the busiest size'),
               ('Formula', 'Sensitive', 'urgent', 20, true, 'open', 'Only a few families use it, so it runs out fast'),
               ('Winter coats', 'Child', 'urgent', 30, true, 'open', 'Sizes 8 to 14 are almost gone'),
               ('Shampoo and soap', '', 'normal', 50, false, 'open', null),
               ('Cat litter', '', 'normal', 15, false, 'open', null),
               ('Rice', '', 'normal', 30, true, 'open', null),
               ('Backpacks', '', 'low', 40, false, 'resolved', 'Filled by the Back to School drive')) v(n, var, urg, q, sh, st, note)
  join public.items i on i.organization_id = o and i.name = v.n and coalesce(i.attributes ->> 'variant', '') = v.var;

  -- 7. Thirteen weeks of history (Aug 24 to Nov 16). Pledged deliveries first, then the weekly drop-offs and give-outs.
  create temp table pq (name text, variant text, loc text, qty int, w int, pkey text) on commit drop;
  insert into pq values ('Backpacks', '', 'KM', 80, 3, 'maple'), ('Backpacks', '', 'SRC', 40, 2, 'church'),
                        ('Hats and mitts', '', 'KM', 50, 10, 'legion'), ('Pasta', '', 'KM', 60, 9, 'credit');
  create temp table plg (pkey text, pledge uuid, party uuid, drive uuid, note text) on commit drop;
  insert into plg values ('maple', pl_maple, p_maple, d_bts, 'Backpacks delivered by the school'),
                         ('church', pl_church, p_church, d_bts, 'Backpacks from the congregation'),
                         ('legion', pl_legion, p_legion, d_coat, 'Hats and mitts from the knitting circle'),
                         ('credit', pl_credit, p_credit, d_food, 'Pasta from the staff food drive');

  perform setseed(0.41);
  create temp table wk on commit drop as
  with base as (
    select i.id as item_id, lm.id as loc_id, s.name, s.variant, s.cat, s.price, s.opening, s.fin, s.rtot,
           coalesce(p.qty, 0) as pq, p.w as pw, gs.w,
           case when s.cat in ('Clothing', 'Household goods') then 'home' else 'pantry' end as cgrp,
           case when s.drv = 'bts' and gs.w <= 3 then 'bts' when s.drv = 'food' and gs.w >= 8 then 'food'
                when s.drv = 'coat' and gs.w >= 7 then 'coat' else 'none' end as eff,
           (0.6 + random() * 0.8) * case s.season
              when 'winter' then case when gs.w >= 7 then 3.0 else 0.4 end
              when 'bts' then case when gs.w <= 3 then 4.0 else 0.25 end
              when 'food' then case when gs.w >= 8 then 3.0 else 0.7 end else 1 end as win,
           (0.7 + random() * 0.6) * case s.season
              when 'winter' then case when gs.w >= 8 then 2.5 else 0.5 end
              when 'bts' then case when gs.w <= 4 then 3.0 else 0.3 end
              when 'food' then 1 + 0.1 * gs.w else 1 + 0.04 * gs.w end as wout
    from stock s
    join public.items i on i.organization_id = o and i.name = s.name and coalesce(i.attributes ->> 'variant', '') = s.variant
    join locmap lm on lm.code = s.loc
    left join pq p on p.name = s.name and p.variant = s.variant and p.loc = s.loc
    cross join generate_series(0, 12) as gs(w)
  ), step as (
    select b.*, round((b.rtot - b.pq) * b.win / sum(b.win) over (partition by b.item_id, b.loc_id))::int as rq
    from base b
  )
  select item_id, loc_id, name, variant, cat, price, opening, fin, pq, pw, w, cgrp, eff, rq, wout,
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
    for rec in select p.pkey, p.qty, w2.item_id, w2.loc_id, w2.price from pq p
               join wk w2 on w2.name = p.name and w2.variant = p.variant and w2.w = wn
               join locmap lm on lm.code = p.loc and lm.id = w2.loc_id
               where p.w = wn loop
      tid := (public.post_receive(o, gen_random_uuid(),
        jsonb_build_array(jsonb_build_object('item_id', rec.item_id, 'quantity', rec.qty, 'location_id', rec.loc_id,
          'value', jsonb_build_object('status', 'estimated', 'amount', round(rec.qty * rec.price, 2), 'currency', 'CAD',
                                      'method', 'staff_estimate'))),
        party => (select party from plg where pkey = rec.pkey), note => (select note from plg where pkey = rec.pkey),
        drive => (select drive from plg where pkey = rec.pkey), pledge => (select pledge from plg where pkey = rec.pkey),
        complete_pledge => true) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + time '14:00' + random() * interval '2 hours');
    end loop;

    -- weekly drop-offs, one receipt per drive and kind of goods
    gi := 0;
    for grp in select distinct eff, cgrp from wk where w = wn and rq > 0 order by eff, cgrp loop
      gi := gi + 1;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc_id,
               'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price, 2), 'currency', 'CAD',
                                           'method', 'staff_estimate')))
        into lines from wk where w = wn and rq > 0 and eff = grp.eff and cgrp = grp.cgrp;
      did := case grp.eff when 'bts' then d_bts when 'food' then d_food when 'coat' then d_coat else null end;
      pid := par[1 + (wn * 3 + gi) % ndon];
      tid := (public.post_receive(o, gen_random_uuid(), lines, party => pid, note => 'Weekly drop-off', drive => did)
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + time '15:00' + gi * interval '25 minutes' + random() * interval '15 minutes');
    end loop;

    -- weekly give-outs: pantry hampers, and clothing and household goods
    gi := 0;
    for grp in select distinct cgrp from wk where w = wn and ge > 0 order by cgrp loop
      gi := gi + 1;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', ge, 'location_id', loc_id))
        into lines from wk where w = wn and ge > 0 and cgrp = grp.cgrp;
      tid := (public.post_give(o, gen_random_uuid(), lines,
                note => case grp.cgrp when 'pantry' then 'Weekly pantry hampers' else 'Clothing and household goods' end)
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + case when wn = 12 then 0 else 3 end + time '19:00'
                                  + gi * interval '40 minutes' + random() * interval '15 minutes');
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
  update public.movements m set created_at = x.ts
    from public.transaction_lines l join tx x on x.id = l.transaction_id where m.transaction_line_id = l.id;
  update public.observations set observed_at = timestamptz '2026-08-17 11:00' + random() * interval '3 hours' where organization_id = o;
  alter table public.movements enable trigger movements_append_only;
  alter table public.observations enable trigger observations_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  -- Every line must end exactly where the stock list says
  select count(*) into n
  from stock s
  join public.items i on i.organization_id = o and i.name = s.name and coalesce(i.attributes ->> 'variant', '') = s.variant
  join locmap lm on lm.code = s.loc
  where coalesce((select sum(m.quantity_delta) from public.movements m where m.item_id = i.id and m.location_id = lm.id), 0) <> s.fin;
  if n <> 0 then raise exception 'Stock does not end where it should for % lines, so nothing was changed', n; end if;
end $$;
