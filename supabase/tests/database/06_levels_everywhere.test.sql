-- Pilot feedback round 1: levels on every item, quantity optional when receiving,
-- donors saved with contact details only, and the supporter summary.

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

insert into public.locations (id, organization_id, name) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront');

insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Diapers', 'exact', 'packages'),
  ('d0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'Clothing', 'approximate', 'pieces'),
  ('d0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000a', 'Linens', 'location_only', 'pieces'),
  ('d0000000-0000-0000-0000-00000000000e', 'b0000000-0000-0000-0000-00000000000a', 'Misc', 'not_tracked', 'pieces');

insert into public.items (id, organization_id, category_id, name, unit, minimum) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Pampers size 3', 'packages', 10),
  ('e0000000-0000-0000-0000-0000000000a2', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Huggies size 5', 'packages', 10),
  ('e0000000-0000-0000-0000-0000000000a3', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Stale count item', 'packages', 10),
  ('e0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000c', 'Winter coats', 'pieces', null),
  ('e0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000d', 'Crib sheets', 'pieces', null),
  ('e0000000-0000-0000-0000-00000000000e', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000e', 'Odds and ends', 'pieces', null);

-- A count made 40 days ago for "Stale count item".
insert into public.transactions (id, organization_id, kind, created_at, created_by, client_request_id) values
  ('11000000-0000-0000-0000-0000000000a3', 'b0000000-0000-0000-0000-00000000000a', 'count',
   now() - interval '40 days', 'a0000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-0000000000a3');
insert into public.transaction_lines
  (id, organization_id, transaction_id, item_id, quantity, unit, effect, mode_at_posting, to_location_id, expected_quantity)
values ('22000000-0000-0000-0000-0000000000a3', 'b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-0000000000a3',
  'e0000000-0000-0000-0000-0000000000a3', 20, 'packages', 'ledger', 'exact', 'c0000000-0000-0000-0000-00000000000a', 0);
insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_at) values
  ('b0000000-0000-0000-0000-00000000000a', '22000000-0000-0000-0000-0000000000a3', 'e0000000-0000-0000-0000-0000000000a3',
   'c0000000-0000-0000-0000-00000000000a', 20, 'packages', now() - interval '40 days');

create table public.tt_results (name text primary key, res jsonb);
grant all on public.tt_results to authenticated;

create function pg_temp.act_as(uid uuid, mail text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'email', mail)::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ---------------------------------------------------------------------------
-- A level on every item, alongside any count
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');  -- volunteer

select lives_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"plenty"}]') $$,
  'a counted item can also be given a level');
select lives_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000d","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"low"}]') $$,
  'a location-only item can be given a level');
select lives_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000e","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"okay"},
    {"item_id":"e0000000-0000-0000-0000-00000000000e","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"where","note":"Back room"}]') $$,
  'an item that is not tracked can still have a level and a location note');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"7"}]') $$,
  '23514', null, 'a level is still only ever a named level, never a number');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004', 'dave@example.test');  -- staff reads the state

select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'ok',
  'a fresh Plenty counts as a fine signal even before anything is counted');
select is((select lowest_level from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'plenty',
  'the level is reported as a word on a counted item');
select is((select exact_total from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), null,
  'no count has been taken, so no number is invented');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000d'), 'short',
  'a fresh Low on a location-only item is a shortage');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000e'), 'ok',
  'a fresh Okay on a not-tracked item is fine');
reset role;

-- A count below the minimum, then a Low level on top of an adequate count.
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');  -- admin
select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":5,"location_id":"c0000000-0000-0000-0000-00000000000a"}]');
select public.post_count('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'c0000000-0000-0000-0000-00000000000a',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","counted_quantity":5}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'short',
  'a count under the minimum is a shortage even though the level says Plenty (any fresh shortage wins)');

select public.post_count('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'c0000000-0000-0000-0000-00000000000a',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","counted_quantity":30}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'ok',
  'a good count and a Plenty level agree');
select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"low"}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'short',
  'a fresh Low level makes an item short even when the count looks fine');
select is((select exact_total from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 30::numeric,
  'and the count is still reported as it was, never replaced by the level');

-- Negative or over-given stock is the thing that gets flagged.
select public.post_give('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-0000000000a2","quantity":4,"location_id":"c0000000-0000-0000-0000-00000000000a","override_reason":"found more on the shelf"}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-0000000000a2'), 'check',
  'giving out more than the records show flags the item for a recount');

-- A stale count plus a fresh Okay level: the fresh evidence of "fine" stands.
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-0000000000a3'), 'ok',
  'an old count alone raises no flag: the recorded number is still trusted');
select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-0000000000a3","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"level","level":"okay"}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-0000000000a3'), 'ok',
  'a fresh Okay level settles a stale count');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000c'), 'unknown',
  'an approximate item with no level yet is unknown');
reset role;

-- ---------------------------------------------------------------------------
-- Quantity is optional unless the item is counted exactly
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
insert into public.tt_results values ('noq', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c"}]'));
select is((select effect from public.transaction_lines where transaction_id = (select (res ->> 'transaction_id')::uuid from public.tt_results where name = 'noq')),
  'history', 'an uncounted item can be received without a quantity');
select is((select quantity from public.transaction_lines where transaction_id = (select (res ->> 'transaction_id')::uuid from public.tt_results where name = 'noq')),
  null, 'and no quantity is invented');
insert into public.tt_results values ('cnt', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","quantity":50,"location_id":"c0000000-0000-0000-0000-00000000000a","count":true}]'));
select is((select effect from public.transaction_lines where transaction_id = (select (res ->> 'transaction_id')::uuid from public.tt_results where name = 'cnt')),
  'ledger', 'a level-tracked item can also have its amount added to a count');
select is((select balance from public.stock_positions where item_id = 'e0000000-0000-0000-0000-00000000000c'),
  50::numeric, 'and the number is kept alongside any level');
insert into public.tt_results values ('noq_exact', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a"}]'));
select is((select effect from public.transaction_lines where transaction_id = (select (res ->> 'transaction_id')::uuid from public.tt_results where name = 'noq_exact')),
  'history', 'even a counted item can be received without a quantity; the count is left alone');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":3}]') $$,
  '23514', null, 'a quantity for a counted item still needs a place');
insert into public.tt_results values ('give_noloc', public.post_give(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":2}]'));
select is((select effect from public.transaction_lines where transaction_id = (select (res ->> 'transaction_id')::uuid from public.tt_results where name = 'give_noloc')),
  'history', 'giving out without a place is written in the history only');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","quantity":0}]') $$,
  '23514', null, 'a quantity of zero is still refused');
reset role;

-- ---------------------------------------------------------------------------
-- Donors saved from the receiving screen
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
insert into public.tt_results values ('d1', public.save_donor('b0000000-0000-0000-0000-00000000000a', 'Maple Dental', 'front@maple.example', '555-0100'));
select is((select res ->> 'created' from public.tt_results where name = 'd1'), 'true', 'a donor can be saved with a name and contact details');
select is((public.save_donor('b0000000-0000-0000-0000-00000000000a', 'maple dental') ->> 'created'), 'false', 'the same name is matched, not duplicated');
select is((public.save_donor('b0000000-0000-0000-0000-00000000000a', 'Maple Dental', 'someone-else@example.test') ->> 'created'), 'false',
  'a matching name is reused even when other contact details are offered');
insert into public.tt_results values ('d2', public.save_donor('b0000000-0000-0000-0000-00000000000a', null, 'Anon.Giver@Example.test'));
select is((select name from public.parties where id = (select (res ->> 'party_id')::uuid from public.tt_results where name = 'd2')), 'Unnamed donor',
  'a donor with only an email is saved without a name');
select is((public.save_donor('b0000000-0000-0000-0000-00000000000a', null, 'anon.giver@example.test') ->> 'created'), 'false',
  'the same email finds the same unnamed donor');
select throws_ok($$ select public.save_donor('b0000000-0000-0000-0000-00000000000a', null, null, null) $$,
  '23514', null, 'a donor needs at least a name, an email or a phone number');
select throws_ok($$ select public.save_donor('b0000000-0000-0000-0000-00000000000a', 'X', 'not-an-email') $$,
  '23514', null, 'an invalid email is refused');
select is((select count(*)::int from public.party_contacts), 0, 'a volunteer can add contact details but never reads them back');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004', 'dave@example.test');
select is((select email from public.party_contacts where party_id = (select (res ->> 'party_id')::uuid from public.tt_results where name = 'd1')),
  'front@maple.example', 'staff see the contact details');
select is((select count(*)::int from public.party_contacts), 2, 'staff see both saved contacts');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003', 'carol@example.test');
select throws_ok($$ select public.save_donor('b0000000-0000-0000-0000-00000000000a', 'Infiltrator') $$,
  '42501', null, 'another organization cannot add donors here');
reset role;

-- ---------------------------------------------------------------------------
-- Supporter summary
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004', 'dave@example.test');
select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"description":"4 bags mixed","quantity":4,"unit":"bags"}]',
  (select (res ->> 'party_id')::uuid from public.tt_results where name = 'd1'));
select is((select gifts from public.party_summary where party_id = (select (res ->> 'party_id')::uuid from public.tt_results where name = 'd1')),
  1::bigint, 'the summary counts a supporter''s gifts');
select isnt((select last_gift_at from public.party_summary where party_id = (select (res ->> 'party_id')::uuid from public.tt_results where name = 'd1')),
  null, 'and knows when they last gave');
select is((select has_contact from public.party_summary where party_id = (select (res ->> 'party_id')::uuid from public.tt_results where name = 'd1')),
  true, 'staff can see that contact details exist');
reset role;
select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select is((select has_contact from public.party_summary where party_id = (select (res ->> 'party_id')::uuid from public.tt_results where name = 'd1')),
  false, 'a volunteer is never told whether contact details exist');
reset role;

-- ---------------------------------------------------------------------------
-- Level meanings
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select lives_ok($$ select public.apply_setup('b0000000-0000-0000-0000-00000000000a',
  '{"level_hints":{"low":"Under a week of supply","plenty":"More than a month"}}') $$, 'an admin can describe what the levels mean');
select is((select level_hints ->> 'low' from public.org_settings where organization_id = 'b0000000-0000-0000-0000-00000000000a'),
  'Under a week of supply', 'the wording is saved');
reset role;
select pg_temp.act_as('a0000000-0000-0000-0000-000000000004', 'dave@example.test');
select throws_ok($$ select public.apply_setup('b0000000-0000-0000-0000-00000000000a', '{"level_hints":{"low":"x"}}') $$,
  '42501', null, 'staff cannot change what the levels mean');
reset role;

select * from finish();
rollback;
