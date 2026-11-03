-- Pilot feedback round 5: drive goals with no amount, and maps with areas.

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
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront'),
  ('c0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Their shop');
insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Food', 'exact', 'cans');
insert into public.items (id, organization_id, category_id, name, unit) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Beans', 'cans');
insert into public.drives (id, organization_id, name) values
  ('f0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Fall drive');

create function pg_temp.act_as(uid uuid, mail text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'email', mail)::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ---------------------------------------------------------------------------
-- Goals with no amount
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select lives_ok($$ insert into public.drive_targets (organization_id, drive_id, category_id)
  values ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a') $$,
  'a drive goal can follow a category with no amount');
select throws_ok($$ insert into public.drive_targets (organization_id, drive_id, category_id, quantity)
  values ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 50) $$,
  '23514', null, 'an amount still needs a unit');

-- ---------------------------------------------------------------------------
-- Maps
-- ---------------------------------------------------------------------------

select lives_ok($$ update public.locations set map_image = 'data:image/jpeg;base64,AAAA' where id = 'c0000000-0000-0000-0000-00000000000a' $$,
  'staff can add a picture to a place');
select lives_ok($$ insert into public.location_areas (id, organization_id, location_id, name, x, y, w, h)
  values ('77000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', 'Back room shelf', 10, 20, 30, 25) $$,
  'staff can mark an area on it');
select throws_ok($$ insert into public.location_areas (organization_id, location_id, name, x, y, w, h)
  values ('b0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', 'Off the map', 90, 20, 150, 25) $$,
  '23514', null, 'an area cannot run off the picture');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select is((select count(*)::int from public.location_areas), 1, 'volunteers see the areas');
select throws_ok($$ insert into public.location_areas (organization_id, location_id, name, x, y, w, h)
  values ('b0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', 'Volunteer area', 1, 1, 10, 10) $$,
  '42501', null, 'but volunteers cannot draw them');

select lives_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"where","area_id":"77000000-0000-0000-0000-00000000000a"}]') $$,
  'anyone can say an item is in an area, with no other note');
select is((select note from public.location_notes where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'Back room shelf',
  'the area''s name becomes the note');
select is((select area_id from public.location_notes where item_id = 'e0000000-0000-0000-0000-00000000000a'),
  '77000000-0000-0000-0000-00000000000a'::uuid, 'and the area is remembered for the map');

select lives_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"where","area_id":"77000000-0000-0000-0000-00000000000a","note":"top shelf"}]') $$,
  'a note can be added to an area');
select is((select note from public.location_notes where item_id = 'e0000000-0000-0000-0000-00000000000a'), 'Back room shelf: top shelf',
  'the note follows the area name');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003', 'carol@example.test');
select is((select count(*)::int from public.location_areas), 0, 'another organization sees none of it');
select throws_ok($$ select public.post_observation('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","location_id":"c0000000-0000-0000-0000-00000000000a","kind":"where","note":"x"}]') $$,
  '42501', null, 'and cannot write into it');
reset role;

select * from finish();
rollback;
