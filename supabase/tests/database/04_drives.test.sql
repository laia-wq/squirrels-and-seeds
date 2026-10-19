-- Phase 3 acceptance tests: drives, pledges, targets, receipts linked to drives,
-- progress that never mixes units, supporters, and follow-ups.

begin;
select * from no_plan();

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.test'),  -- admin, org A
  ('a0000000-0000-0000-0000-000000000002', 'bob@example.test'),    -- volunteer, org A
  ('a0000000-0000-0000-0000-000000000003', 'carol@example.test'),  -- admin, org B
  ('a0000000-0000-0000-0000-000000000004', 'dave@example.test');   -- staff, org A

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

insert into public.locations (id, organization_id, name, is_collection_point) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront', false),
  ('c0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'Library drop-off', true),
  ('c0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Org B shelf', false);

insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Diapers', 'exact', 'packages'),
  ('d0000000-0000-0000-0000-00000000000f', 'b0000000-0000-0000-0000-00000000000a', 'Food', 'not_tracked', 'kg'),
  ('d0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Food', 'exact', 'kg');

insert into public.items (id, organization_id, category_id, name, unit) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Pampers size 3', 'packages'),
  ('e0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-00000000000b', 'Canned food', 'kg');

insert into public.parties (id, organization_id, name, type) values
  ('f0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Maple Dental', 'organizer'),
  ('f0000000-0000-0000-0000-0000000000a2', 'b0000000-0000-0000-0000-00000000000a', 'Rotary Club', 'donor'),
  ('f0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Org B donor', 'donor');

insert into public.drives (id, organization_id, series_id, name, organizer_id, starts_on, ends_on, status) values
  ('aa000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000a', '55000000-0000-0000-0000-000000000001',
   'Harvest Drive 2025', 'f0000000-0000-0000-0000-00000000000a', '2025-10-01', '2025-10-18', 'open'),
  ('aa000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', gen_random_uuid(),
   'Org B Drive', 'f0000000-0000-0000-0000-00000000000b', null, null, 'planned');
insert into public.drive_locations (drive_id, location_id, organization_id) values
  ('aa000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a');
insert into public.drive_targets (id, organization_id, drive_id, item_id, category_id, quantity, unit) values
  ('ab000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-00000000000a', null, 20, 'packages'),
  ('ab000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001',
   null, 'd0000000-0000-0000-0000-00000000000f', 500, 'kg');

insert into public.pledges (id, organization_id, drive_id, party_id, description, quantity, unit, quantity_approximate) values
  ('ac000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-0000000000a2', 'About 200 items, mostly toiletries', 200, 'items', true),
  ('ac000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-0000000000a2', 'Canned goods', 50, 'kg', false);

create table public.tt_results (name text primary key, res jsonb);
grant all on public.tt_results to authenticated;
create function public.tt_id(n text) returns uuid language sql stable as
  $$ select (res ->> 'transaction_id')::uuid from public.tt_results where name = n $$;
grant execute on function public.tt_id(text) to authenticated;

create function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ---------------------------------------------------------------------------
-- Who can see and change what
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob, volunteer
select is((select count(*)::int from public.drives), 1, 'a volunteer sees their organization''s drives');
select is((select count(*)::int from public.pledges), 2, 'a volunteer can see pledges');
select throws_ok($$ insert into public.drives (organization_id, name) values ('b0000000-0000-0000-0000-00000000000a', 'Rogue drive') $$,
  '42501', null, 'a volunteer cannot create a drive');
select throws_ok($$ insert into public.pledges (organization_id, party_id, description)
  values ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-0000000000a2', 'x') $$,
  '42501', null, 'a volunteer cannot record a pledge');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003');  -- carol, org B
select is((select count(*)::int from public.drives), 1, 'another organization sees only its own drive');
select is((select count(*)::int from public.pledges), 0, 'another organization sees none of these pledges');
select is((select count(*)::int from public.drive_targets), 0, 'another organization sees none of these targets');
select is((select count(*)::int from public.drive_target_progress), 0, 'another organization sees none of this progress');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');  -- dave, staff
select lives_ok($$ insert into public.drives (organization_id, name, status) values ('b0000000-0000-0000-0000-00000000000a', 'Spring Drive', 'planned') $$,
  'staff can create a drive');
select throws_ok($$ insert into public.drive_targets (organization_id, drive_id, quantity, unit)
  values ('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001', 5, 'kg') $$,
  '23514', null, 'a target must name a category or an item');
select throws_ok($$ insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  values ('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000a', 0, 'kg') $$,
  '23514', null, 'a target quantity must be positive');
select throws_ok($$ insert into public.pledges (organization_id, party_id, description, quantity)
  values ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-0000000000a2', 'Some boxes', 5) $$,
  '23514', null, 'a pledged quantity must carry its unit');
select lives_ok($$ insert into public.pickups (organization_id, drive_id, place, scheduled_at)
  values ('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001', '12 Main St', now() + interval '2 days') $$,
  'a pickup can be recorded (screens come later)');
select throws_ok($$ insert into public.drives (organization_id, name, starts_on, ends_on)
  values ('b0000000-0000-0000-0000-00000000000a', 'Backwards', '2026-02-01', '2026-01-01') $$,
  '23514', null, 'a drive cannot end before it starts');
reset role;

-- ---------------------------------------------------------------------------
-- Receipts linked to drives, donors and pledges
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob receives

insert into public.tt_results values ('r1', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":12,"location_id":"c0000000-0000-0000-0000-00000000000a"}]',
  'f0000000-0000-0000-0000-0000000000a2', null, null, 'aa000000-0000-0000-0000-000000000001'));
select is((select drive_id from public.transactions where id = public.tt_id('r1')), 'aa000000-0000-0000-0000-000000000001'::uuid,
  'a receipt records its drive');
select is((select party_id from public.transactions where id = public.tt_id('r1')), 'f0000000-0000-0000-0000-0000000000a2'::uuid,
  'a receipt records its donor');

insert into public.tt_results values ('r2', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"category_id":"d0000000-0000-0000-0000-00000000000f","description":"Cans and boxes","quantity":40,"unit":"kg","unsorted":true},
    {"category_id":"d0000000-0000-0000-0000-00000000000f","description":"Mixed boxes","quantity":3,"unit":"boxes","unsorted":true}]',
  null, null, null, 'aa000000-0000-0000-0000-000000000001'));
select is((select party_id from public.transactions where id = public.tt_id('r2')), null,
  'an anonymous receipt has no donor');

insert into public.tt_results values ('r3', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"category_id":"d0000000-0000-0000-0000-00000000000f","description":"Supplies for no drive","quantity":99,"unit":"kg"}]'));
select is((select drive_id from public.transactions where id = public.tt_id('r3')), null, 'a receipt can belong to no drive');

select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"category_id":"d0000000-0000-0000-0000-00000000000f","description":"x","quantity":1,"unit":"kg"}]',
  null, null, null, gen_random_uuid()) $$, '23514', null, 'an unknown drive is refused');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"category_id":"d0000000-0000-0000-0000-00000000000f","description":"x","quantity":1,"unit":"kg"}]',
  null, null, null, 'aa000000-0000-0000-0000-00000000000b') $$, '23514', null, 'another organization''s drive is refused');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"category_id":"d0000000-0000-0000-0000-00000000000f","description":"x","quantity":1,"unit":"kg"}]',
  'f0000000-0000-0000-0000-00000000000b') $$, '23514', null, 'another organization''s donor is refused');

-- A receipt against a pledge inherits the pledge's donor and drive; any member can complete it.
insert into public.tt_results values ('r4', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"category_id":"d0000000-0000-0000-0000-00000000000f","description":"Canned goods","quantity":50,"unit":"kg"}]',
  null, null, null, null, 'ac000000-0000-0000-0000-000000000002', true));
select is((select drive_id from public.transactions where id = public.tt_id('r4')), 'aa000000-0000-0000-0000-000000000001'::uuid,
  'a receipt against a pledge inherits its drive');
select is((select party_id from public.transactions where id = public.tt_id('r4')), 'f0000000-0000-0000-0000-0000000000a2'::uuid,
  'a receipt against a pledge inherits its donor');
select is((select status from public.pledges where id = 'ac000000-0000-0000-0000-000000000002'), 'fulfilled',
  'completing a pledge from the receipt marks it fulfilled');
select is((select status from public.pledges where id = 'ac000000-0000-0000-0000-000000000001'), 'promised',
  'receiving something else leaves other pledges promised');
reset role;

-- ---------------------------------------------------------------------------
-- Progress never mixes units, and pledged is not received
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');  -- dave
select is((select received_quantity from public.drive_target_progress where target_id = 'ab000000-0000-0000-0000-000000000001'), 12::numeric,
  'an item target counts receipts of that item');
select is((select received_quantity from public.drive_target_progress where target_id = 'ab000000-0000-0000-0000-000000000002'), 90::numeric,
  'a category target counts itemized and unitemized receipts in its own unit (40 + 50 kg)');
select is((select quantity from public.drive_received_by_unit where drive_id = 'aa000000-0000-0000-0000-000000000001' and unit = 'boxes'), 3::numeric,
  'receipts in another unit are listed separately, never converted');
select is((select quantity from public.drive_received_by_unit where drive_id = 'aa000000-0000-0000-0000-000000000001' and unit = 'kg'), 90::numeric,
  'the by-unit view agrees with the target for kg');
select is((select count(*)::int from public.drive_received_by_unit where drive_id = 'aa000000-0000-0000-0000-000000000001'), 3,
  'there are three units received: packages, kg and boxes');
select is((select quantity from public.drive_pledged where drive_id = 'aa000000-0000-0000-0000-000000000001' and unit = 'items'), 200::numeric,
  'an outstanding pledge is shown separately');
select is((select quantity_approximate from public.drive_pledged where drive_id = 'aa000000-0000-0000-0000-000000000001' and unit = 'items'), true,
  'an approximate pledge stays marked approximate');
select is((select count(*)::int from public.drive_pledged where drive_id = 'aa000000-0000-0000-0000-000000000001' and unit = 'kg'), 0,
  'a fulfilled pledge no longer counts as outstanding');
select is((select count(*)::int from public.movements where item_id = 'e0000000-0000-0000-0000-00000000000a'), 1,
  'a pledge created no stock movement; only the real receipt did');

-- Reversing a receipt removes it from progress.
select public.reverse_transaction('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), public.tt_id('r1'));
select is((select received_quantity from public.drive_target_progress where target_id = 'ab000000-0000-0000-0000-000000000001'), 0::numeric,
  'a reversed receipt stops counting toward the target');
reset role;

-- ---------------------------------------------------------------------------
-- Supporters
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');
select is((select quantity from public.party_history where party_id = 'f0000000-0000-0000-0000-0000000000a2' and unit = 'kg'), 50::numeric,
  'a supporter''s history sums what they gave, by unit');
select is((select receipts from public.party_history where party_id = 'f0000000-0000-0000-0000-0000000000a2' and unit = 'kg'), 1::bigint,
  'and counts their receipts');
select is((select count(*)::int from public.party_history where party_id = 'f0000000-0000-0000-0000-0000000000a2' and unit = 'packages'), 0,
  'a reversed gift is not in their history');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob
insert into public.tt_results values ('p1', jsonb_build_object('transaction_id', (public.find_or_create_party(
  'b0000000-0000-0000-0000-00000000000a', 'Willow School') ->> 'party_id')));
select is((public.find_or_create_party('b0000000-0000-0000-0000-00000000000a', 'willow school  ') ->> 'created'), 'false',
  'the same name is matched, not duplicated');
select is((public.find_or_create_party('b0000000-0000-0000-0000-00000000000a', 'WILLOW SCHOOL') ->> 'party_id')::uuid,
  public.tt_id('p1'), 'and returns the same donor');
select is((select count(*)::int from public.parties where lower(name) = 'willow school'), 1, 'only one donor row exists');
select throws_ok($$ select public.find_or_create_party('b0000000-0000-0000-0000-00000000000a', '   ') $$,
  '23514', null, 'a blank name is refused');
select is((select count(*)::int from public.party_contacts), 0, 'a volunteer still cannot read donor contacts');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003');  -- carol
select throws_ok($$ select public.find_or_create_party('b0000000-0000-0000-0000-00000000000a', 'Infiltrator') $$,
  '42501', null, 'another organization cannot add donors here');
reset role;

-- ---------------------------------------------------------------------------
-- Next year's drive, and closing a drive
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');  -- dave
insert into public.tt_results values ('dup', jsonb_build_object('transaction_id', public.duplicate_drive(
  'b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001', 'Harvest Drive 2026', '2026-10-01', '2026-10-17')));
select is((select series_id from public.drives where id = public.tt_id('dup')), '55000000-0000-0000-0000-000000000001'::uuid,
  'the copy stays in the same series');
select is((select status from public.drives where id = public.tt_id('dup')), 'planned', 'the copy starts as planned');
select is((select organizer_id from public.drives where id = public.tt_id('dup')), 'f0000000-0000-0000-0000-00000000000a'::uuid,
  'the organizer carries over');
select is((select count(*)::int from public.drive_targets where drive_id = public.tt_id('dup')), 2, 'targets carry over');
select is((select count(*)::int from public.drive_locations where drive_id = public.tt_id('dup')), 1, 'collection points carry over');
select is((select count(*)::int from public.pledges where drive_id = public.tt_id('dup')), 0, 'pledges do not carry over');
select is((select count(*)::int from public.transactions where drive_id = public.tt_id('dup')), 0, 'receipts do not carry over');
select is((select received_quantity from public.drive_target_progress where drive_id = public.tt_id('dup') and unit = 'kg'), 0::numeric,
  'the new drive starts at zero');

select is((public.close_drive('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001') ->> 'follow_ups_created'), '2',
  'closing a drive suggests a thank-you and next year''s drive');
select is((select status from public.drives where id = 'aa000000-0000-0000-0000-000000000001'), 'closed', 'the drive is closed');
select is((public.close_drive('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001') ->> 'follow_ups_created'), '0',
  'closing again suggests nothing new');
select is((select count(*)::int from public.follow_ups where drive_id = 'aa000000-0000-0000-0000-000000000001'), 2,
  'there are still exactly two follow-ups');
select is((select due_on from public.follow_ups where drive_id = 'aa000000-0000-0000-0000-000000000001' and body like 'Plan next year%'),
  '2026-09-18'::date, 'next year''s drive is suggested 11 months after the drive ended');
select is((select body from public.follow_ups where drive_id = 'aa000000-0000-0000-0000-000000000001' and body like 'Thank%'),
  'Thank Maple Dental for Harvest Drive 2025', 'the thank-you names the organizer and the drive');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob
select is((select count(*)::int from public.follow_ups), 0, 'a volunteer cannot read follow-ups');
select throws_ok($$ select public.close_drive('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a volunteer cannot close a drive');
select throws_ok($$ select public.duplicate_drive('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a volunteer cannot copy a drive');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003');  -- carol
select throws_ok($$ select public.duplicate_drive('b0000000-0000-0000-0000-00000000000a', 'aa000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'another organization cannot copy this drive');
select throws_ok($$ select public.duplicate_drive('b0000000-0000-0000-0000-00000000000b', 'aa000000-0000-0000-0000-000000000001') $$,
  '23514', null, 'a drive id from another organization is not recognised');
reset role;

select * from finish();
rollback;
