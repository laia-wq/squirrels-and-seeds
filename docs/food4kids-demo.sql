-- DEMO ONLY. Builds a private example organization for the Food4Kids Waterloo Region demo call: made-up stock,
-- three food drives with targets and pledges, and about three months of made-up receipts and give-outs.
-- Everything is created through the app's own functions (as the owner's account), so it behaves like real data.
-- Run it once in the Supabase SQL editor. It stops with an error, changing nothing, if the organization already exists.
-- To remove it later: delete the organization "Food4Kids Waterloo Region (demo)" (everything under it goes with it).
do $$
declare
  uid uuid;
  o uuid;
  wh uuid; ps uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid;
  d1 uuid; d2 uuid; d3 uuid;
  pl_oat uuid;
  res jsonb;
  r record;
  g1 int; g2 int; g3 int;
  tid uuid;
  n int;
begin
  select id into uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if uid is null then raise exception 'owner account not found'; end if;
  if exists (select 1 from public.organizations where name = 'Food4Kids Waterloo Region (demo)') then
    raise exception 'The Food4Kids demo organization already exists';
  end if;

  -- Act as the owner's account so the app's functions accept the calls.
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);

  o := public.create_organization('Food4Kids Waterloo Region (demo)', 'Laia');
  insert into public.locations (organization_id, name) values (o, 'Warehouse') returning id into wh;
  insert into public.locations (organization_id, name) values (o, 'Packing station') returning id into ps;

  -- Stock: category, item, unit, minimum, where it is kept, opening count, total given out, received through drives
  create temp table stock (cat text, name text, unit text, minimum int, loc text, opening int, gives int, recv int) on commit drop;
  insert into stock values
    ('Breakfast', 'Oatmeal packets',      'packs',    60,  'Warehouse',       35, 30,  40),
    ('Breakfast', 'Cereal',               'boxes',    80,  'Warehouse',       90, 60, 100),
    ('Meals',     'Pasta',                'packages', 100, 'Warehouse',      240, 80,   0),
    ('Meals',     'Macaroni and cheese',  'boxes',    120, 'Warehouse',       80, 50,  40),
    ('Meals',     'Canned tuna',          'cans',     80,  'Warehouse',       75, 40,  60),
    ('Meals',     'Canned beans',         'cans',     100, 'Warehouse',       35, 30,  35),
    ('Meals',     'Canned soup',          'cans',     100, 'Warehouse',      120,  0,   0),
    ('Meals',     'Pasta sauce',          'jars',     60,  'Warehouse',       85,  0,   0),
    ('Snacks',    'Granola bars',         'boxes',    50,  'Packing station', 58, 30,   0),
    ('Snacks',    'Fruit cups',           'packs',    100, 'Packing station', 300, 90,  0),
    ('Snacks',    'Applesauce cups',      'packs',    100, 'Packing station', 24, 20,  60),
    ('Snacks',    'Crackers',             'boxes',    60,  'Packing station', 72,  0,   0),
    ('Drinks',    'Shelf-stable milk',    'cartons',  120, 'Warehouse',      200, 50,   0),
    ('Drinks',    'Juice boxes',          'boxes',    80,  'Packing station', 38,  0,   0);

  res := public.import_items(o, (
    select jsonb_agg(jsonb_build_object('category', cat, 'name', name, 'unit', unit, 'minimum', minimum,
                                        'location', loc, 'quantity', opening))
    from stock));
  if (res ->> 'ok')::boolean is not true then raise exception 'Import failed: %', res; end if;

  -- Community groups running drives (made up)
  insert into public.parties (organization_id, name, type) values (o, 'Maple Grove Elementary (example)', 'organizer') returning id into p1;
  insert into public.parties (organization_id, name, type) values (o, 'Riverside Rotary Club (example)', 'organizer') returning id into p2;
  insert into public.parties (organization_id, name, type) values (o, 'Lakeshore Church Youth Group (example)', 'organizer') returning id into p3;
  insert into public.parties (organization_id, name, type) values (o, 'Northfield Office Team (example)', 'organizer') returning id into p4;

  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Fall Food Drive', p1, date '2026-10-26', date '2026-11-27', 'open',
          'Collection boxes in the school lobby and at the Rotary meetings. Cans and boxed meals are needed most.') returning id into d1;
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Holiday Break Snack Drive', p2, date '2026-12-07', date '2027-01-15', 'planned',
          'Snacks and drinks that kids can pack themselves while school is out.') returning id into d2;
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Back to School Breakfast Drive', p3, date '2026-08-17', date '2026-09-11', 'closed',
          'Cereal and applesauce collected after Sunday services.') returning id into d3;

  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, d1, i.id, v.q, i.unit
  from (values ('Canned beans', 150), ('Macaroni and cheese', 200), ('Canned tuna', 120), ('Oatmeal packets', 100)) v(n, q)
  join public.items i on i.organization_id = o and i.name = v.n;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, d2, i.id, v.q, i.unit
  from (values ('Granola bars', 120), ('Fruit cups', 200), ('Juice boxes', 150)) v(n, q)
  join public.items i on i.organization_id = o and i.name = v.n;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, d3, i.id, v.q, i.unit
  from (values ('Cereal', 120), ('Applesauce cups', 80)) v(n, q)
  join public.items i on i.organization_id = o and i.name = v.n;

  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on, status)
  values (o, d1, p1, 'Canned beans and tuna from the school families', 100, 'cans', date '2026-11-27', 'promised'),
         (o, d1, p4, 'Macaroni and cheese from the office food drive', 120, 'boxes', date '2026-11-24', 'promised'),
         (o, d2, p2, 'Granola bars from the club members', 80, 'boxes', date '2026-12-18', 'promised'),
         (o, d2, p4, 'Juice boxes', 60, 'boxes', date '2026-12-14', 'promised');
  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on, status)
  values (o, d1, p3, 'Oatmeal packets from the youth group', 40, 'packs', date '2026-11-10', 'promised') returning id into pl_oat;

  create temp table tx (id uuid primary key, ts timestamptz) on commit drop;

  -- Receipts from the drives (the items were counted in when they arrived)
  tid := (public.post_receive(o, gen_random_uuid(),
    (select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', s.recv, 'location_id', l.id))
     from stock s join public.items i on i.organization_id = o and i.name = s.name
     join public.locations l on l.organization_id = o and l.name = s.loc where s.name in ('Canned beans', 'Canned tuna')),
    party => p1, note => 'Fall Food Drive drop-off', drive => d1) ->> 'transaction_id')::uuid;
  insert into tx values (tid, timestamptz '2026-11-03 10:00' + random() * interval '5 hours');

  tid := (public.post_receive(o, gen_random_uuid(),
    (select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', s.recv, 'location_id', l.id))
     from stock s join public.items i on i.organization_id = o and i.name = s.name
     join public.locations l on l.organization_id = o and l.name = s.loc where s.name = 'Oatmeal packets'),
    party => p3, note => 'Oatmeal from the youth group', drive => d1, pledge => pl_oat, complete_pledge => true) ->> 'transaction_id')::uuid;
  insert into tx values (tid, timestamptz '2026-11-10 10:00' + random() * interval '5 hours');

  tid := (public.post_receive(o, gen_random_uuid(),
    (select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', s.recv, 'location_id', l.id))
     from stock s join public.items i on i.organization_id = o and i.name = s.name
     join public.locations l on l.organization_id = o and l.name = s.loc where s.name = 'Macaroni and cheese'),
    party => p4, note => 'Office food drive, first load', drive => d1) ->> 'transaction_id')::uuid;
  insert into tx values (tid, timestamptz '2026-11-12 10:00' + random() * interval '5 hours');

  tid := (public.post_receive(o, gen_random_uuid(),
    (select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', s.recv, 'location_id', l.id))
     from stock s join public.items i on i.organization_id = o and i.name = s.name
     join public.locations l on l.organization_id = o and l.name = s.loc where s.name in ('Cereal', 'Applesauce cups')),
    party => p3, note => 'Back to School Breakfast Drive', drive => d3) ->> 'transaction_id')::uuid;
  insert into tx values (tid, timestamptz '2026-09-08 10:00' + random() * interval '5 hours');

  -- Give-outs: the weekly food packages, in three rounds
  for n in 1..3 loop
    tid := (public.post_give(o, gen_random_uuid(),
      (select jsonb_agg(jsonb_build_object('item_id', i.id, 'location_id', l.id,
         'quantity', case n when 1 then s.gives / 3 when 2 then s.gives / 3 else s.gives - 2 * (s.gives / 3) end))
       from stock s join public.items i on i.organization_id = o and i.name = s.name
       join public.locations l on l.organization_id = o and l.name = s.loc
       where s.gives > 0 and (case n when 3 then s.gives - 2 * (s.gives / 3) else s.gives / 3 end) > 0),
      note => 'Weekly food packages') ->> 'transaction_id')::uuid;
    insert into tx values (tid, case n when 1 then timestamptz '2026-11-02 14:00' when 2 then timestamptz '2026-11-09 14:00'
                                       else timestamptz '2026-11-16 14:00' end + random() * interval '2 hours');
  end loop;

  -- The opening count is the oldest entry
  for r in select id from public.transactions where organization_id = o and kind = 'count' loop
    insert into tx values (r.id, timestamptz '2026-08-17 10:00' + random() * interval '3 hours');
  end loop;

  -- Give the history real dates (the append-only guards are off only for this, then back on)
  alter table public.movements disable trigger movements_append_only;
  alter table public.transactions disable trigger transactions_append_only;
  update public.transactions t set occurred_at = x.ts, created_at = x.ts from tx x where t.id = x.id;
  update public.movements m set created_at = x.ts
    from public.transaction_lines l join tx x on x.id = l.transaction_id where m.transaction_line_id = l.id;
  alter table public.movements enable trigger movements_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  -- Check the stock ended where it should
  select count(*) into n
  from stock s join public.items i on i.organization_id = o and i.name = s.name
  where coalesce((select sum(m.quantity_delta) from public.movements m where m.item_id = i.id), 0)
        <> s.opening + s.recv - s.gives;
  if n <> 0 then raise exception 'Stock does not add up for % items, so nothing was created', n; end if;
end $$;
