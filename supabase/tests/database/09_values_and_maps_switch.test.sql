-- Pilot feedback round 6: the maps switch, and estimated values kept to staff.

begin;
select * from no_plan();

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.test'),  -- admin
  ('a0000000-0000-0000-0000-000000000002', 'bob@example.test');    -- volunteer
insert into public.organizations (id, name) values ('b0000000-0000-0000-0000-00000000000a', 'Org A');
insert into public.memberships (organization_id, user_id, role) values
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'admin'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000002', 'volunteer');
insert into public.org_settings (organization_id) values ('b0000000-0000-0000-0000-00000000000a');
insert into public.locations (id, organization_id, name) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront');
insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Clothing', 'exact', 'pieces');
insert into public.items (id, organization_id, category_id, name, unit) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Coats', 'pieces');

create function pg_temp.act_as(uid uuid, mail text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'email', mail)::text, true);
  execute 'set local role authenticated';
end;
$$;

-- The maps switch
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select lives_ok($$ select public.apply_setup('b0000000-0000-0000-0000-00000000000a',
  '{"capabilities":["stock","giveout","maps","value"]}') $$, 'maps and values can be switched on');
select is((select 'maps' = any (enabled_capabilities) from public.org_settings), true, 'and the choice is saved');

-- Staff record a value; volunteers cannot
select lives_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":4,"location_id":"c0000000-0000-0000-0000-00000000000a","value":{"status":"estimated","amount":80,"method":"staff_estimate"}}]') $$,
  'staff can record an estimated value');
select is((public.value_summary('b0000000-0000-0000-0000-00000000000a') -> 0 ->> 'total')::numeric, 80::numeric,
  'staff get the total value received');
select throws_ok($$ select amount from (select value_amount as amount from public.transaction_lines) x $$,
  '42501', null, 'the value column cannot be read directly, even by an admin');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000a","value":{"status":"estimated","amount":999}}]') $$,
  '42501', null, 'a volunteer cannot record a value');
select throws_ok($$ select public.value_summary('b0000000-0000-0000-0000-00000000000a') $$,
  '42501', null, 'or see the totals');
select lives_ok($$ select quantity, unit, effect from public.transaction_lines $$, 'but everything else on a line stays readable');
reset role;

select * from finish();
rollback;
