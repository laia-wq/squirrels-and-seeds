-- Pilot feedback round 3: unknown amounts are flagged, feedback is private to the team,
-- and items can say how much one piece weighs.

begin;
select * from no_plan();

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.test'),  -- admin, org A
  ('a0000000-0000-0000-0000-000000000002', 'bob@example.test'),    -- volunteer, org A
  ('a0000000-0000-0000-0000-000000000003', 'carol@example.test');  -- admin, org B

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

-- ---------------------------------------------------------------------------
-- Unknown amounts
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":10,"location_id":"c0000000-0000-0000-0000-00000000000a"}]');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'ok',
  'a known amount from the records is fine');
select is((select unknown_amount from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), false,
  'nothing is unknown yet');

select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a"}]');
select is((select unknown_amount from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), true,
  'a receipt with no number marks the amount as unknown');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'check',
  'and the item is flagged for a count instead of being quietly ignored');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select public.post_count('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'c0000000-0000-0000-0000-00000000000a',
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","counted_quantity":14}]');
select is((select unknown_amount from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), false,
  'a count taken afterwards settles the unknown amount');
select is((select state from public.item_state where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'ok',
  'and the flag clears');
reset role;

-- ---------------------------------------------------------------------------
-- Piece weight
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select lives_ok($$ update public.items set piece_weight = 1.5, piece_weight_unit = 'lb' where id = 'e0000000-0000-0000-0000-00000000000a' $$,
  'staff can say how much one piece weighs, and in what unit');
select throws_ok($$ update public.items set piece_weight_unit = null where id = 'e0000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'a piece weight always comes with its unit');
select throws_ok($$ update public.items set piece_weight = 0, piece_weight_unit = 'lb' where id = 'e0000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'a piece cannot weigh nothing');
reset role;

-- ---------------------------------------------------------------------------
-- Feedback
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select lives_ok($$ insert into public.feedback (organization_id, kind, message, page, role)
  values ('b0000000-0000-0000-0000-00000000000a', 'idea', 'Please add a dark mode', 'home', 'volunteer') $$,
  'a volunteer can send feedback');
select is((select count(*)::int from public.feedback), 1, 'and sees their own');
select throws_ok($$ insert into public.feedback (organization_id, kind, message)
  values ('b0000000-0000-0000-0000-00000000000b', 'idea', 'sneaky') $$,
  '42501', null, 'feedback cannot be sent into another organization');
select throws_ok($$ insert into public.feedback (organization_id, kind, message)
  values ('b0000000-0000-0000-0000-00000000000a', 'idea', '   ') $$,
  '23514', null, 'an empty message is refused');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select is((select count(*)::int from public.feedback), 1, 'an admin reads the team''s feedback');
select lives_ok($$ update public.feedback set status = 'read' where organization_id = 'b0000000-0000-0000-0000-00000000000a' $$,
  'and can mark it read');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003', 'carol@example.test');
select is((select count(*)::int from public.feedback), 0, 'another organization sees none of it');
reset role;

select * from finish();
rollback;
