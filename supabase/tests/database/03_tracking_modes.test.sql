-- Phase 2 acceptance tests: levels, location notes, derived item state, needs,
-- organization setup, and CSV import.

begin;
select * from no_plan();

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.test'),  -- admin, org A
  ('a0000000-0000-0000-0000-000000000002', 'bob@example.test'),    -- volunteer, org A
  ('a0000000-0000-0000-0000-000000000003', 'carol@example.test'),  -- admin, org B
  ('a0000000-0000-0000-0000-000000000004', 'dave@example.test'),   -- staff, org A
  ('a0000000-0000-0000-0000-000000000005', 'eve@example.test');    -- no membership

insert into public.organizations (id, name) values
  ('b0000000-0000-0000-0000-00000000000a', 'Org A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Org B');
insert into public.memberships (organization_id, user_id, role) values
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'admin'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000002', 'volunteer'),
  ('b0000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-000000000003', 'admin'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000004', 'staff');
insert into public.org_settings (organization_id) values
  ('b0000000-0000-0000-0000-00000000000a'),
  ('b0000000-0000-0000-0000-00000000000b');

insert into public.locations (id, organization_id, name, visibility) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront', 'all'),
  ('c0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'Upstairs closet', 'all'),
  ('c0000000-0000-0000-0000-0000000000a1', 'b0000000-0000-0000-0000-00000000000a', 'Confidential site', 'restricted'),
  ('c0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Org B shelf', 'all');

insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Diapers', 'exact', 'packages'),
  ('d0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'Clothing', 'approximate', 'pieces'),
  ('d0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000a', 'Linens', 'location_only', 'pieces'),
  ('d0000000-0000-0000-0000-00000000000e', 'b0000000-0000-0000-0000-00000000000a', 'Misc', 'not_tracked', 'pieces'),
  ('d0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Food', 'exact', 'kg');

insert into public.items (id, organization_id, category_id, name, unit, minimum, target) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Pampers size 3', 'packages', 10, 20),
  ('e0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000c', 'Winter coats', 'pieces', null, null),
  ('e0000000-0000-0000-0000-0000000000c2', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000c', 'Hats', 'pieces', null, null),
  ('e0000000-0000-0000-0000-0000000000c3', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000c', 'Scarves', 'pieces', null, null),
  ('e0000000-0000-0000-0000-0000000000c4', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000c', 'Mittens', 'pieces', null, null),
  ('e0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000d', 'Crib sheets', 'pieces', null, null),
  ('e0000000-0000-0000-0000-00000000000e', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000e', 'Odds and ends', 'pieces', null, null),
  ('e0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-00000000000b', 'Canned food', 'kg', null, null);

-- A stale "Okay" for Hats (40 days old) and an "Unknown" for Scarves.
insert into public.observations (organization_id, item_id, location_id, kind, level, observed_at) values
  ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-0000000000c2',
   'c0000000-0000-0000-0000-00000000000a', 'level', 'okay', now() - interval '40 days'),
  ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-0000000000c3',
   'c0000000-0000-0000-0000-00000000000a', 'level', 'unknown', now());

create table public.tt_results (name text primary key, res jsonb);
grant all on public.tt_results to authenticated;

create function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ---------------------------------------------------------------------------
-- Levels and location notes
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob, volunteer

insert into public.tt_results values ('lvl1', public.post_observation(
  'b0000000-0000-0000-0000-00000000000a', '96000000-0000-0000-0000-000000000001',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"low","source":"eyeballed"}]'));
select is((select res ->> 'recorded' from public.tt_results where name = 'lvl1'), '1', 'a volunteer can record a level');
select is((public.post_observation(
  'b0000000-0000-0000-0000-00000000000a', '96000000-0000-0000-0000-000000000001',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"low"}]') ->> 'duplicate'),
  'true', 'a repeated request id records nothing twice');
select is((select count(*)::int from public.observations where item_id = 'e0000000-0000-0000-0000-00000000000c'), 1,
  'only one observation exists after the duplicate');
select is((select level from public.item_levels where item_id = 'e0000000-0000-0000-0000-00000000000c'), 'low',
  'the latest level is available with its date');

select lives_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000d","location_id":"c0000000-0000-0000-0000-00000000000c","kind":"where","note":"Upstairs closet, shelf 2"}]') $$,
  'a location note can be recorded for a location-only item');
select is((select note from public.location_notes where item_id = 'e0000000-0000-0000-0000-00000000000d'), 'Upstairs closet, shelf 2',
  'the location note is retrievable');

select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"plenty"}]') $$,
  '23514', null, 'an exact item cannot be given a level');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000d","location_id":"c0000000-0000-0000-0000-00000000000c","kind":"level","level":"low"}]') $$,
  '23514', null, 'a location-only item cannot be given a level');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000e","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"where","note":"Somewhere"}]') $$,
  '23514', null, 'a not-tracked item takes no observations');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"3"}]') $$,
  '23514', null, 'a level must be one of the named levels, never a number');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000d","location_id":"c0000000-0000-0000-0000-00000000000c","kind":"where","note":"  "}]') $$,
  '23514', null, 'a location note cannot be blank');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","location_id":"c0000000-0000-0000-0000-0000000000a1","kind":"level","level":"low"}]') $$,
  '42501', null, 'a volunteer cannot observe at a restricted location');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000b","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"low"}]') $$,
  '23514', null, 'an item from another organization is not recognised');
select throws_ok($$ insert into public.observations (organization_id, item_id, location_id, kind, level)
  values ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000000c', 'c0000000-0000-0000-0000-00000000000a', 'level', 'plenty') $$,
  '42501', null, 'clients cannot write observations directly');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000005');  -- eve
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"low"}]') $$,
  '42501', null, 'a non-member cannot record observations');
reset role;

-- ---------------------------------------------------------------------------
-- Derived item state
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');  -- alice

select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000c'), 'short',
  'a fresh Low level is a shortage');
select is((select lowest_level from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000c'), 'low',
  'the level is reported as a word');
select is((select exact_total from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000c'), null,
  'an approximate item never reports a number');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-0000000000c2'), 'check',
  'a stale Okay level means check the shelf, not fine');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-0000000000c3'), 'check',
  'an Unknown level means check the shelf, not zero and not fine');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-0000000000c4'), 'unknown',
  'no observation at all is unknown');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000d'), 'untracked',
  'a location-only item never claims a quantity');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000e'), 'untracked',
  'a not-tracked item never claims a quantity');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'unknown',
  'an exact item with no stock records is unknown');

select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"plenty"}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000c'), 'ok',
  'a newer Plenty replaces the earlier Low');

-- Exact item: 5 counted against a minimum of 10 and a target of 20.
select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":5,"location_id":"c0000000-0000-0000-0000-00000000000a"}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'check',
  'received but never counted stock is not trusted as a shortage');
select public.post_count('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'c0000000-0000-0000-0000-00000000000a',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","counted_quantity":5}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'short',
  'a fresh count under the minimum is a shortage');
select is((select shortfall from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 15::numeric,
  'the shortfall is target minus counted');
select public.post_count('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'c0000000-0000-0000-0000-00000000000a',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","counted_quantity":30}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'ok',
  'a fresh count above the minimum is fine');
select is((select lowest_level from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), null,
  'an exact item never reports a level');
reset role;

-- ---------------------------------------------------------------------------
-- Needs
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');  -- dave, staff
select lives_ok($$ insert into public.needs (organization_id, title, urgency, shareable)
  values ('b0000000-0000-0000-0000-00000000000a', 'Winter coats, any size', 'urgent', true) $$,
  'staff can post a need that has no inventory record');
select lives_ok($$ insert into public.needs (organization_id, item_id, location_id, quantity, unit)
  values ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 12, 'packages') $$,
  'staff can post a need for a restricted location');
select throws_ok($$ insert into public.needs (organization_id, urgency)
  values ('b0000000-0000-0000-0000-00000000000a', 'normal') $$,
  '23514', null, 'a need must say what is needed');
select throws_ok($$ insert into public.needs (organization_id, title, quantity)
  values ('b0000000-0000-0000-0000-00000000000a', 'Blankets', 5) $$,
  '23514', null, 'a needed quantity must carry its unit');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob
select is((select count(*)::int from public.needs), 1, 'a volunteer sees needs, except those at restricted places');
select throws_ok($$ insert into public.needs (organization_id, title)
  values ('b0000000-0000-0000-0000-00000000000a', 'Volunteer need') $$,
  '42501', null, 'a volunteer cannot post needs');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003');  -- carol, org B
select is((select count(*)::int from public.needs), 0, 'another organization sees none of these needs');
select is((select count(*)::int from public.item_state), 1, 'another organization sees only its own item states');
reset role;

-- ---------------------------------------------------------------------------
-- Organization setup
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');  -- staff
select throws_ok($$ select public.apply_setup('b0000000-0000-0000-0000-00000000000a', '{"give_out_label":"Hand out"}') $$,
  '42501', null, 'staff cannot change organization setup');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');  -- admin
select lives_ok($$ select public.apply_setup('b0000000-0000-0000-0000-00000000000a',
  '{"capabilities":["stock","needs"],"give_out_label":"Hand out","recipient_noun":"client","home_cards":["attention"]}',
  '[{"name":"Hygiene","default_mode":"approximate","default_unit":"packs","attribute_names":["brand"]},{"name":"Diapers","default_mode":"approximate"}]',
  'Should be ignored') $$, 'an admin can apply setup');
select is((select give_out_label from public.org_settings where organization_id = 'b0000000-0000-0000-0000-00000000000a'),
  'Hand out', 'the give-out wording is configurable');
select is((select enabled_capabilities from public.org_settings where organization_id = 'b0000000-0000-0000-0000-00000000000a'),
  array['stock', 'needs'], 'capabilities are switched on and off');
select is((select default_mode from public.categories where organization_id = 'b0000000-0000-0000-0000-00000000000a' and name = 'Hygiene'),
  'approximate', 'a starter category is created with its tracking mode');
select is((select default_mode from public.categories where organization_id = 'b0000000-0000-0000-0000-00000000000a' and name = 'Diapers'),
  'exact', 'an existing category is left untouched');
select is((select count(*)::int from public.locations where organization_id = 'b0000000-0000-0000-0000-00000000000a' and name = 'Should be ignored'), 0,
  'a first location is only created when the organization has none');
select lives_ok($$ select public.apply_setup('b0000000-0000-0000-0000-00000000000a', '{"capabilities":["stock","giveout","needs"]}') $$,
  'giving out is a separate capability');
select throws_ok($$ select public.apply_setup('b0000000-0000-0000-0000-00000000000a', '{"capabilities":["stock","time_travel"]}') $$,
  '23514', null, 'an unknown capability is rejected');
reset role;

-- ---------------------------------------------------------------------------
-- CSV import
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');  -- staff

insert into public.tt_results values ('imp1', public.import_items('b0000000-0000-0000-0000-00000000000a',
  '[{"category":"Formula","name":"Enfamil","variant":"Stage 1","unit":"containers","minimum":"4","location":"Storefront","quantity":"12"},
    {"category":"Formula","name":"Similac","variant":"Stage 2","unit":"containers","location":"storefront","quantity":"0"},
    {"category":"Diapers","name":"Huggies size 5","unit":"packages"}]'));
select is((select res ->> 'ok' from public.tt_results where name = 'imp1'), 'true', 'a valid file imports');
select is((select res ->> 'items_created' from public.tt_results where name = 'imp1'), '3', 'three items were created');
select is((select res ->> 'categories_created' from public.tt_results where name = 'imp1'), '1', 'the new category was created');
select is((select res ->> 'counted' from public.tt_results where name = 'imp1'), '2', 'two opening counts were recorded');
select is((select balance from public.stock_positions sp join public.items i on i.id = sp.item_id where i.name = 'Enfamil'), 12::numeric,
  'the opening count became the balance');
select is((select status from public.stock_positions sp join public.items i on i.id = sp.item_id where i.name = 'Enfamil'), 'fresh',
  'an imported opening count is a verified count');
select is((select balance from public.stock_positions sp join public.items i on i.id = sp.item_id where i.name = 'Similac'), 0::numeric,
  'an explicit zero is a real zero');
select is((select count(*)::int from public.stock_positions sp join public.items i on i.id = sp.item_id where i.name = 'Huggies size 5'), 0,
  'an item with no quantity gets no balance (unknown is not zero)');
select is((select attributes ->> 'variant' from public.items where name = 'Enfamil'), 'Stage 1', 'the variant column is kept');

select is((public.import_items('b0000000-0000-0000-0000-00000000000a',
  '[{"category":"Formula","name":"Enfamil","variant":"Stage 1","unit":"containers","location":"Storefront","quantity":"12"}]') ->> 'items_existing'),
  '1', 're-importing the same file does not duplicate items');
select is((select count(*)::int from public.items where name = 'Enfamil'), 1, 'still one Enfamil');

select is((select count(*)::int from public.items), 10, 'items before the bad import');
insert into public.tt_results values ('imp2', public.import_items('b0000000-0000-0000-0000-00000000000a',
  '[{"category":"Toiletries","name":"Shampoo","unit":"bottles"},
    {"category":"Toiletries","name":"","unit":"bottles"},
    {"category":"Formula","name":"Gerber","unit":"containers","quantity":"abc","location":"Storefront"},
    {"category":"Formula","name":"Nestle","unit":"containers","quantity":"3","location":"Moon base"},
    {"category":"Formula","name":"Enfamil","variant":"Stage 1","unit":"cans"},
    {"category":"Diapers","name":"Pampers size 3","unit":"packages","quantity":"4"}]'));
select is((select res ->> 'ok' from public.tt_results where name = 'imp2'), 'false', 'a file with bad rows is refused');
select is((select count(*)::int from public.items), 10, 'nothing was written, not even the valid rows');
select is((select jsonb_array_length(res -> 'errors') from public.tt_results where name = 'imp2'), 5, 'every problem is reported');
select is((select (res -> 'errors' -> 0 ->> 'row') from public.tt_results where name = 'imp2'), '3',
  'errors name the spreadsheet row (the header is row 1)');
select is((select (res -> 'errors' -> 3 ->> 'message') from public.tt_results where name = 'imp2'),
  'Enfamil is already counted in containers, not cans', 'a unit mismatch with an existing item is reported');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- volunteer
select throws_ok($$ select public.import_items('b0000000-0000-0000-0000-00000000000a',
  '[{"category":"X","name":"Y","unit":"z"}]') $$, '42501', null, 'a volunteer cannot import');
reset role;

select * from finish();
rollback;
