-- Phase 1 acceptance tests: posting functions, overrides, counts, undo, freshness,
-- and a randomized check that the balance always equals the sum of the ledger.

begin;
select * from no_plan();

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.test'),  -- admin, org A
  ('a0000000-0000-0000-0000-000000000002', 'bob@example.test'),    -- volunteer, org A
  ('a0000000-0000-0000-0000-000000000003', 'carol@example.test'),  -- admin, org B
  ('a0000000-0000-0000-0000-000000000005', 'eve@example.test');    -- not a member of anything

insert into public.organizations (id, name) values
  ('b0000000-0000-0000-0000-00000000000a', 'Org A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Org B');
insert into public.memberships (organization_id, user_id, role) values
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'admin'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000002', 'volunteer'),
  ('b0000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-000000000003', 'admin');
insert into public.org_settings (organization_id) values
  ('b0000000-0000-0000-0000-00000000000a'),
  ('b0000000-0000-0000-0000-00000000000b');

insert into public.locations (id, organization_id, name, holds_stock, distributable, visibility) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront', true, true, 'all'),
  ('c0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'Storage unit', true, true, 'all'),
  ('c0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000a', 'To sort', true, false, 'all'),
  ('c0000000-0000-0000-0000-00000000000e', 'b0000000-0000-0000-0000-00000000000a', 'Drop-off point', false, true, 'all'),
  ('c0000000-0000-0000-0000-0000000000a1', 'b0000000-0000-0000-0000-00000000000a', 'Confidential site', true, true, 'restricted'),
  ('c0000000-0000-0000-0000-0000000000f1', 'b0000000-0000-0000-0000-00000000000a', 'Walk A', true, true, 'all'),
  ('c0000000-0000-0000-0000-0000000000f2', 'b0000000-0000-0000-0000-00000000000a', 'Walk B', true, true, 'all'),
  ('c0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Org B shelf', true, true, 'all');

insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Diapers', 'exact', 'packages'),
  ('d0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'Toiletries', 'approximate', 'packs'),
  ('d0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Food', 'exact', 'kg');

insert into public.items (id, organization_id, category_id, name, unit) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Pampers size 3', 'packages'),
  ('e0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000c', 'Baby wipes', 'packs'),
  ('e0000000-0000-0000-0000-0000000000f1', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Walk item', 'packages'),
  ('e0000000-0000-0000-0000-0000000000d1', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Stale item', 'packages'),
  ('e0000000-0000-0000-0000-0000000000d2', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Recount item', 'packages'),
  ('e0000000-0000-0000-0000-0000000000d3', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Count item', 'packages'),
  ('e0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-00000000000b', 'Canned food', 'kg');

-- Entries with explicit past timestamps (the ledger cannot be edited, so insert them as history).
insert into public.transactions (id, organization_id, kind, created_at, created_by, client_request_id) values
  ('11000000-0000-0000-0000-0000000000d1', 'b0000000-0000-0000-0000-00000000000a', 'count',
   now() - interval '40 days', 'a0000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-0000000000d1'),
  ('11000000-0000-0000-0000-0000000000d2', 'b0000000-0000-0000-0000-00000000000a', 'count',
   now() - interval '2 days', 'a0000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-0000000000d2'),
  ('11000000-0000-0000-0000-0000000000d3', 'b0000000-0000-0000-0000-00000000000a', 'give',
   now() - interval '1 day', 'a0000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-0000000000d3'),
  ('11000000-0000-0000-0000-0000000000d4', 'b0000000-0000-0000-0000-00000000000a', 'receive',
   now() - interval '1 hour', 'a0000000-0000-0000-0000-000000000002', '98000000-0000-0000-0000-0000000000d4'),
  ('11000000-0000-0000-0000-0000000000d5', 'b0000000-0000-0000-0000-00000000000a', 'count',
   now(), 'a0000000-0000-0000-0000-000000000002', '98000000-0000-0000-0000-0000000000d5');

insert into public.transaction_lines
  (id, organization_id, transaction_id, item_id, quantity, unit, effect, mode_at_posting, from_location_id, to_location_id, expected_quantity, override_reason)
values
  ('22000000-0000-0000-0000-0000000000d1', 'b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-0000000000d1',
   'e0000000-0000-0000-0000-0000000000d1', 10, 'packages', 'ledger', 'exact', null, 'c0000000-0000-0000-0000-00000000000a', 0, null),
  ('22000000-0000-0000-0000-0000000000d2', 'b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-0000000000d2',
   'e0000000-0000-0000-0000-0000000000d2', 10, 'packages', 'ledger', 'exact', null, 'c0000000-0000-0000-0000-00000000000a', 0, null),
  ('22000000-0000-0000-0000-0000000000d3', 'b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-0000000000d3',
   'e0000000-0000-0000-0000-0000000000d2', 3, 'packages', 'ledger', 'exact', 'c0000000-0000-0000-0000-00000000000a', null, null, 'shelf not recounted'),
  ('22000000-0000-0000-0000-0000000000d5', 'b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-0000000000d5',
   'e0000000-0000-0000-0000-0000000000d3', 0, 'packages', 'ledger', 'exact', null, 'c0000000-0000-0000-0000-00000000000a', 0, null);
insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_at) values
  ('b0000000-0000-0000-0000-00000000000a', '22000000-0000-0000-0000-0000000000d1', 'e0000000-0000-0000-0000-0000000000d1',
   'c0000000-0000-0000-0000-00000000000a', 10, 'packages', now() - interval '40 days'),
  ('b0000000-0000-0000-0000-00000000000a', '22000000-0000-0000-0000-0000000000d2', 'e0000000-0000-0000-0000-0000000000d2',
   'c0000000-0000-0000-0000-00000000000a', 10, 'packages', now() - interval '2 days'),
  ('b0000000-0000-0000-0000-00000000000a', '22000000-0000-0000-0000-0000000000d3', 'e0000000-0000-0000-0000-0000000000d2',
   'c0000000-0000-0000-0000-00000000000a', -3, 'packages', now() - interval '1 day');

create table public.tt_results (name text primary key, res jsonb);
grant all on public.tt_results to authenticated;

create function public.tt_id(n text) returns uuid language sql stable as
  $$ select (res ->> 'transaction_id')::uuid from public.tt_results where name = n $$;
grant execute on function public.tt_id(text) to authenticated;

create function public.tt_results_overrides(n text) returns int language sql stable as
  $$ select (res ->> 'overrides')::int from public.tt_results where name = n $$;
grant execute on function public.tt_results_overrides(text) to authenticated;

create function public.tt_results_variance(n text) returns numeric language sql stable as
  $$ select (res -> 'variances' -> 0 ->> 'difference')::numeric from public.tt_results where name = n $$;
grant execute on function public.tt_results_variance(text) to authenticated;

create function public.tt_bal(item uuid, loc uuid) returns numeric language sql stable as
  $$ select coalesce((select balance from public.stock_positions where item_id = item and location_id = loc), 0) $$;
grant execute on function public.tt_bal(uuid, uuid) to authenticated;

create function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ---------------------------------------------------------------------------
-- Receive
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');  -- alice, admin

insert into public.tt_results values ('recv1', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', '97000000-0000-0000-0000-000000000001',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":24,"location_id":"c0000000-0000-0000-0000-00000000000a"}]'));
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a'), 24::numeric,
  'receiving an exact item adds to the balance');
select is((select status from public.stock_positions where item_id = 'e0000000-0000-0000-0000-00000000000a'
           and location_id = 'c0000000-0000-0000-0000-00000000000a'), 'not_verified',
  'a position with no count is shown as not verified');

select is((public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', '97000000-0000-0000-0000-000000000001',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":24,"location_id":"c0000000-0000-0000-0000-00000000000a"}]') ->> 'duplicate'),
  'true', 'resubmitting the same request id is reported as a duplicate');
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a'), 24::numeric,
  'a duplicate submission does not change the balance');

select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":3,"unit":"bottles","location_id":"c0000000-0000-0000-0000-00000000000a"}]') $$,
  '23514', null, 'a receipt in the wrong unit is rejected');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":0,"location_id":"c0000000-0000-0000-0000-00000000000a"}]') $$,
  '23514', null, 'a zero quantity is rejected');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":3}]') $$,
  '23514', null, 'an exact item needs a location');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":3,"location_id":"c0000000-0000-0000-0000-00000000000e"}]') $$,
  '23514', null, 'stock cannot be received into a location that does not hold stock');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), '[]') $$,
  '23514', null, 'an empty receipt is rejected');

-- Unitemized and approximate receipts never create a balance.
insert into public.tt_results values ('bags', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"category_id":"d0000000-0000-0000-0000-00000000000c","description":"4 bags mixed","quantity":4,"unit":"bags","unsorted":true,
     "value":{"status":"estimated","amount":60,"currency":"CAD","method":"staff_estimate"}}]'));
select is((select count(*)::int from public.movements where transaction_line_id in
  (select id from public.transaction_lines where transaction_id = public.tt_id('bags'))), 0,
  'an unitemized receipt creates no stock movement');
select is((select effect from public.transaction_lines where transaction_id = public.tt_id('bags')), 'history',
  'an unitemized receipt is recorded as history');
-- Values are private to staff: read the stored value as the owner, since members read it through
-- value_summary instead of the table itself.
select is((select (public.value_summary('b0000000-0000-0000-0000-00000000000a') -> 0 ->> 'total')::numeric), 60::numeric,
  'estimated value is stored on the receipt line and reported to staff');

insert into public.tt_results values ('wipes', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","quantity":6,"location_id":"c0000000-0000-0000-0000-00000000000c"}]'));
select is((select effect from public.transaction_lines where transaction_id = public.tt_id('wipes')), 'history',
  'receiving an approximate-mode item is history only');
select is((select count(*)::int from public.movements where item_id = 'e0000000-0000-0000-0000-00000000000c'), 0,
  'receiving an approximate-mode item posts no ledger movement');
select is((select mode_at_posting from public.transaction_lines where transaction_id = public.tt_id('wipes')), 'approximate',
  'the tracking mode in force is stamped on the line');

-- ---------------------------------------------------------------------------
-- Give out and overrides
-- ---------------------------------------------------------------------------

insert into public.tt_results values ('give1', public.post_give(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":5,"location_id":"c0000000-0000-0000-0000-00000000000a"}]',
  'CASE-1042'));
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a'), 19::numeric,
  'giving out reduces the balance');
select is((select reference from public.transactions where id = public.tt_id('give1')), 'CASE-1042',
  'a free-text reference is kept and nothing about the recipient is stored');

select throws_ok($$ select public.post_give('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":25,"location_id":"c0000000-0000-0000-0000-00000000000a"}]') $$,
  'SS001', null, 'going below the recorded balance asks for a reason');
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a'), 19::numeric,
  'a refused give-out changes nothing');

insert into public.tt_results values ('give2', public.post_give(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":25,"location_id":"c0000000-0000-0000-0000-00000000000a",
     "override_reason":"more on the shelf than recorded"}]'));
select is((public.tt_results_overrides('give2')), 1, 'the override is reported');
select is((select override_reason from public.transaction_lines where transaction_id = public.tt_id('give2')),
  'more on the shelf than recorded', 'the override reason is stored on the line');
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a'), -6::numeric,
  'the balance goes negative rather than hiding the discrepancy');

reset role;
update public.org_settings set checkout_policy = 'block' where organization_id = 'b0000000-0000-0000-0000-00000000000a';
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');
select throws_ok($$ select public.post_give('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000a",
     "override_reason":"trying anyway"}]') $$,
  'SS002', null, 'an organization that blocks overrides refuses even with a reason');
reset role;
update public.org_settings set checkout_policy = 'warn' where organization_id = 'b0000000-0000-0000-0000-00000000000a';
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');

-- Approximate items: giving out records history and never touches a level.
insert into public.tt_results values ('give_wipes', public.post_give(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000c","quantity":2}]'));
select is((select effect from public.transaction_lines where transaction_id = public.tt_id('give_wipes')), 'history',
  'giving out an approximate item is history only');
select is((select count(*)::int from public.observations where item_id = 'e0000000-0000-0000-0000-00000000000c'), 0,
  'giving out an approximate item does not change its level');

-- ---------------------------------------------------------------------------
-- Move, and the unsorted queue
-- ---------------------------------------------------------------------------

select lives_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":10,"location_id":"c0000000-0000-0000-0000-00000000000d","unsorted":true}]') $$,
  'stock can be received into a To sort location');
select throws_ok($$ select public.post_give('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000d"}]') $$,
  '23514', null, 'stock in a non-distributable location cannot be given out');

select is((select count(*)::int from public.transactions where kind = 'receive' and organization_id = 'b0000000-0000-0000-0000-00000000000a'), 5,
  'five receipts so far (including fixtures)');
insert into public.tt_results values ('move1', public.post_move(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":10,
     "from_location_id":"c0000000-0000-0000-0000-00000000000d","to_location_id":"c0000000-0000-0000-0000-00000000000c"}]'));
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000d'), 0::numeric, 'a move empties the source');
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000c'), 10::numeric, 'a move fills the destination');
select is((select sum(balance) from public.stock_positions where item_id = 'e0000000-0000-0000-0000-00000000000a'), 4::numeric,
  'a move does not change the total on hand');
select is((select count(*)::int from public.transactions where kind = 'receive' and organization_id = 'b0000000-0000-0000-0000-00000000000a'), 5,
  'a move is not recorded as a donation');
select is((public.value_summary('b0000000-0000-0000-0000-00000000000a') -> 0 ->> 'lines')::int, 1,
  'a move carries no value: only the one valued receipt is counted');
select throws_ok($$ select public.post_move('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,
     "from_location_id":"c0000000-0000-0000-0000-00000000000c","to_location_id":"c0000000-0000-0000-0000-00000000000c"}]') $$,
  '23514', null, 'a move needs two different locations');

-- ---------------------------------------------------------------------------
-- Counts and freshness
-- ---------------------------------------------------------------------------

insert into public.tt_results values ('count1', public.post_count(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'c0000000-0000-0000-0000-00000000000c',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","counted_quantity":8}]'));
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000c'), 8::numeric,
  'a count sets the balance to what was found');
select is((public.tt_results_variance('count1')), -2::numeric, 'the variance shows expected 10, found 8');
select is((select status from public.stock_positions where item_id = 'e0000000-0000-0000-0000-00000000000a'
           and location_id = 'c0000000-0000-0000-0000-00000000000c'), 'fresh', 'a counted position is fresh');
select is((select expected_quantity from public.transaction_lines where transaction_id = public.tt_id('count1')), 10::numeric,
  'the expected quantity at count time is kept on the line');

select is((select status from public.stock_positions where item_id = 'e0000000-0000-0000-0000-0000000000d1'), 'stale',
  'a count older than the recheck interval is stale');
select is((select status from public.stock_positions where item_id = 'e0000000-0000-0000-0000-0000000000d2'), 'recount_needed',
  'an override since the last count flags the position for recounting');
select is((select recheck_days from public.stock_positions where item_id = 'e0000000-0000-0000-0000-0000000000d1'), 30,
  'the organization default recheck interval applies');

reset role;
update public.categories set recheck_days = 60 where id = 'd0000000-0000-0000-0000-00000000000a';
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');
select is((select status from public.stock_positions where item_id = 'e0000000-0000-0000-0000-0000000000d1'), 'fresh',
  'a longer category interval keeps the same 40 day old count fresh');
reset role;
update public.categories set recheck_days = 7 where id = 'd0000000-0000-0000-0000-00000000000a';
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');
select is((select recheck_days from public.stock_positions where item_id = 'e0000000-0000-0000-0000-0000000000d1'), 7,
  'a category recheck interval overrides the default');

select throws_ok($$ select public.post_count('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  'c0000000-0000-0000-0000-00000000000c', '[{"item_id":"e0000000-0000-0000-0000-00000000000c","counted_quantity":4}]') $$,
  '23514', null, 'only exact-tracked items can be counted');
select lives_ok($$ select public.post_count('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  'c0000000-0000-0000-0000-00000000000c', '[{"item_id":"e0000000-0000-0000-0000-00000000000a","counted_quantity":0}]') $$,
  'counting zero is a valid, explicit count');

-- ---------------------------------------------------------------------------
-- Undo and correction
-- ---------------------------------------------------------------------------

insert into public.tt_results values ('rev1', public.reverse_transaction(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), public.tt_id('give1'), 'wrong item'));
select is(public.tt_bal('e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a'), -1::numeric,
  'reversing a give-out restores the 5 packages (-6 becomes -1)');
select is((select reverses_id from public.transactions where id = public.tt_id('rev1')), public.tt_id('give1'),
  'the reversal is linked to the original');
select is((select count(*)::int from public.transactions where id = public.tt_id('give1')), 1,
  'the original entry is still there');
select throws_ok($$ select public.reverse_transaction('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  public.tt_id('give1')) $$, 'SS003', null, 'an entry cannot be reversed twice');
select throws_ok($$ select public.reverse_transaction('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  public.tt_id('rev1')) $$, 'SS003', null, 'a correction cannot be reversed');
select is((select sum(quantity_delta) from public.movements where item_id = 'e0000000-0000-0000-0000-00000000000a'
           and location_id = 'c0000000-0000-0000-0000-00000000000a'), -1::numeric,
  'the balance equals the sum of the ledger after a reversal');
reset role;

-- ---------------------------------------------------------------------------
-- Volunteers, other organizations, restricted locations
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob, volunteer
insert into public.tt_results values ('bob1', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":3,"location_id":"c0000000-0000-0000-0000-00000000000a"}]'));
select lives_ok($$ select public.reverse_transaction('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), public.tt_id('bob1')) $$,
  'a volunteer can undo their own entry straight away');
select throws_ok($$ select public.reverse_transaction('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), public.tt_id('recv1')) $$,
  '42501', null, 'a volunteer cannot undo someone else''s entry');
select throws_ok($$ select public.reverse_transaction('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '11000000-0000-0000-0000-0000000000d4') $$,
  '42501', null, 'a volunteer cannot undo their own entry after 10 minutes');
select throws_ok($$ select public.reverse_transaction('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '11000000-0000-0000-0000-0000000000d5') $$,
  '42501', null, 'a volunteer cannot reverse a count');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-0000000000a1"}]') $$,
  '42501', null, 'a volunteer cannot post to a restricted location');
select is((select count(*)::int from public.stock_positions where location_id = 'c0000000-0000-0000-0000-0000000000a1'), 0,
  'restricted positions are hidden from a volunteer');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003');  -- carol, org B
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000a"}]') $$,
  '42501', null, 'a member of another organization cannot post here');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000b', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000b"}]') $$,
  '23514', null, 'an item from another organization is not recognised');
select throws_ok($$ select public.reverse_transaction('b0000000-0000-0000-0000-00000000000b', gen_random_uuid(), public.tt_id('recv1')) $$,
  '23514', null, 'another organization''s transaction cannot be reversed through your own');
select is((select count(*)::int from public.stock_positions where organization_id = 'b0000000-0000-0000-0000-00000000000a'), 0,
  'stock positions of another organization are invisible');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000005');  -- eve, no membership
select throws_ok($$ select public.post_give('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000a"}]') $$,
  '42501', null, 'a signed-in non-member cannot give out stock');
reset role;

set local role anon;
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), '[]') $$,
  '42501', null, 'an anonymous caller cannot post');
reset role;

-- ---------------------------------------------------------------------------
-- Randomized invariant: balance == sum of the ledger == an independent running total
-- ---------------------------------------------------------------------------

create function public.tt_random_walk() returns boolean language plpgsql as $$
declare
  item constant uuid := 'e0000000-0000-0000-0000-0000000000f1';
  org constant uuid := 'b0000000-0000-0000-0000-00000000000a';
  locs constant uuid[] := array['c0000000-0000-0000-0000-0000000000f1', 'c0000000-0000-0000-0000-0000000000f2']::uuid[];
  expected numeric[] := array[0, 0];
  stack jsonb := '[]'::jsonb;
  op int; a int; b int; q numeric; before numeric; res jsonb; top jsonb; k int; d jsonb;
  ok boolean := true;
begin
  perform setseed(0.42);
  for k in 1..250 loop
    op := floor(random() * 5)::int;
    a := 1 + floor(random() * 2)::int;
    b := 3 - a;
    q := 1 + floor(random() * 20)::int;
    if op = 0 then
      res := public.post_receive(org, gen_random_uuid(), jsonb_build_array(jsonb_build_object(
        'item_id', item, 'quantity', q, 'location_id', locs[a])));
      expected[a] := expected[a] + q;
      stack := stack || jsonb_build_object('t', res ->> 'transaction_id', 'd', jsonb_build_array(jsonb_build_array(a, q)));
    elsif op = 1 then
      res := public.post_give(org, gen_random_uuid(), jsonb_build_array(jsonb_build_object(
        'item_id', item, 'quantity', q, 'location_id', locs[a], 'override_reason', 'walk')));
      expected[a] := expected[a] - q;
      stack := stack || jsonb_build_object('t', res ->> 'transaction_id', 'd', jsonb_build_array(jsonb_build_array(a, -q)));
    elsif op = 2 then
      res := public.post_move(org, gen_random_uuid(), jsonb_build_array(jsonb_build_object(
        'item_id', item, 'quantity', q, 'from_location_id', locs[a], 'to_location_id', locs[b], 'override_reason', 'walk')));
      expected[a] := expected[a] - q;
      expected[b] := expected[b] + q;
      stack := stack || jsonb_build_object('t', res ->> 'transaction_id',
        'd', jsonb_build_array(jsonb_build_array(a, -q), jsonb_build_array(b, q)));
    elsif op = 3 then
      before := expected[a];
      res := public.post_count(org, gen_random_uuid(), locs[a], jsonb_build_array(jsonb_build_object(
        'item_id', item, 'counted_quantity', q)));
      expected[a] := q;
      stack := stack || jsonb_build_object('t', res ->> 'transaction_id', 'd', jsonb_build_array(jsonb_build_array(a, q - before)));
    elsif jsonb_array_length(stack) > 0 then
      top := stack -> (jsonb_array_length(stack) - 1);
      stack := stack - (jsonb_array_length(stack) - 1);
      perform public.reverse_transaction(org, gen_random_uuid(), (top ->> 't')::uuid);
      for d in select * from jsonb_array_elements(top -> 'd') loop
        expected[(d ->> 0)::int] := expected[(d ->> 0)::int] - (d ->> 1)::numeric;
      end loop;
    end if;
  end loop;

  for k in 1..2 loop
    if public.tt_bal(item, locs[k]) is distinct from expected[k] then ok := false; end if;
    if coalesce((select sum(quantity_delta) from public.movements where item_id = item and location_id = locs[k]), 0)
       is distinct from expected[k] then ok := false; end if;
  end loop;
  return ok;
end;
$$;
grant execute on function public.tt_random_walk() to authenticated;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');
select is(public.tt_random_walk(), true,
  '250 random receive/give/move/count/undo operations keep every balance equal to the ledger');
reset role;

select * from finish();
rollback;
