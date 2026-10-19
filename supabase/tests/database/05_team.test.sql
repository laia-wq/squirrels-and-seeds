-- Team access tests: invitations, shared-tablet stations, last-admin guard,
-- and the "who is helping" label.

begin;
select * from no_plan();

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.test'),  -- admin, org A
  ('a0000000-0000-0000-0000-000000000002', 'bob@example.test'),    -- volunteer, org A
  ('a0000000-0000-0000-0000-000000000003', 'carol@example.test'),  -- admin, org B
  ('a0000000-0000-0000-0000-000000000004', 'dave@example.test'),   -- will be invited
  ('a0000000-0000-0000-0000-000000000005', 'gina@example.test'),   -- not invited
  ('a0000000-0000-0000-0000-000000000006', 'hana@example.test'),   -- invited with limited places
  ('a0000000-0000-0000-0000-000000000007', 'ivan@example.test'),   -- invitation expired
  ('a0000000-0000-0000-0000-0000000000e1', null),                  -- anonymous tablet 1
  ('a0000000-0000-0000-0000-0000000000e2', null);                  -- anonymous tablet 2

insert into public.organizations (id, name) values
  ('b0000000-0000-0000-0000-00000000000a', 'Org A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Org B');
insert into public.memberships (organization_id, user_id, role, email) values
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'admin', 'alice@example.test'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000002', 'volunteer', 'bob@example.test'),
  ('b0000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-000000000003', 'admin', 'carol@example.test');
insert into public.org_settings (organization_id) values
  ('b0000000-0000-0000-0000-00000000000a'),
  ('b0000000-0000-0000-0000-00000000000b');

insert into public.locations (id, organization_id, name, visibility) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront', 'all'),
  ('c0000000-0000-0000-0000-0000000000a1', 'b0000000-0000-0000-0000-00000000000a', 'Confidential site', 'restricted');
insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Diapers', 'exact', 'packages');
insert into public.items (id, organization_id, category_id, name, unit) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Pampers size 3', 'packages');

insert into public.invitations (organization_id, email, role, expires_at) values
  ('b0000000-0000-0000-0000-00000000000a', 'ivan@example.test', 'staff', now() - interval '1 day'),
  ('b0000000-0000-0000-0000-00000000000a', 'anon@example.test', 'staff', now() + interval '1 day');

create table public.tt_results (name text primary key, res jsonb);
grant all on public.tt_results to authenticated;

create function pg_temp.act_as(uid uuid, mail text default null, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'email', mail, 'is_anonymous', anon)::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ---------------------------------------------------------------------------
-- Inviting people
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
insert into public.tt_results values ('inv1', jsonb_build_object('id', public.invite_member(
  'b0000000-0000-0000-0000-00000000000a', '  Dave@Example.test ', 'staff', 'Dave', null)));
select is((select email from public.invitations where id = (select (res ->> 'id')::uuid from public.tt_results where name = 'inv1')),
  'dave@example.test', 'the invited email is tidied to lower case');
select is(public.invite_member('b0000000-0000-0000-0000-00000000000a', 'dave@example.test', 'volunteer', 'Dave', null),
  (select (res ->> 'id')::uuid from public.tt_results where name = 'inv1'), 'inviting the same email again updates the pending invitation');
select is((select count(*)::int from public.invitations where email = 'dave@example.test' and status = 'pending'), 1,
  'there is still only one pending invitation');
select is((select role from public.invitations where email = 'dave@example.test'), 'volunteer', 'the newer role wins');
select throws_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'not-an-email', 'staff') $$,
  '23514', null, 'an invalid email is refused');
select throws_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'x@example.test', 'station') $$,
  '23514', null, 'a station cannot be created by invitation');
select throws_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'bob@example.test', 'staff') $$,
  '23514', null, 'someone already on the team cannot be invited again');
select throws_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'y@example.test', 'staff', null, array[gen_random_uuid()]) $$,
  '23514', null, 'an unknown place is refused');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select throws_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'z@example.test', 'staff') $$,
  '42501', null, 'a volunteer cannot invite');
select is((select count(*)::int from public.invitations), 0, 'a volunteer cannot see invitations');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003', 'carol@example.test');
select throws_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'z@example.test', 'staff') $$,
  '42501', null, 'an admin of another organization cannot invite here');
select is((select count(*)::int from public.invitations), 0, 'another organization sees none of these invitations');
reset role;

-- ---------------------------------------------------------------------------
-- Accepting an invitation by signing in with that email
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004', 'dave@example.test');
select is(public.accept_invitations(), 1, 'signing in with the invited email joins the organization');
select is((select role from public.memberships where user_id = 'a0000000-0000-0000-0000-000000000004'), 'volunteer', 'with the invited role');
select is((select email from public.memberships where user_id = 'a0000000-0000-0000-0000-000000000004'), 'dave@example.test', 'and the email is recorded');
select is((select display_name from public.memberships where user_id = 'a0000000-0000-0000-0000-000000000004'), 'Dave', 'and the name');
select is((select count(*)::int from public.items), 1, 'the new member can see the organization''s items');
select is(public.accept_invitations(), 0, 'accepting twice does nothing');
reset role;
select is((select status from public.invitations where email = 'dave@example.test'), 'accepted', 'the invitation is marked accepted');

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'hana@example.test', 'volunteer', 'Hana',
  array['c0000000-0000-0000-0000-0000000000a1']::uuid[]);
reset role;
select pg_temp.act_as('a0000000-0000-0000-0000-000000000006', 'hana@example.test');
select is(public.accept_invitations(), 1, 'an invitation with limited places is accepted');
select is((select count(*)::int from public.locations where name = 'Confidential site'), 1, 'the invited person sees the place they were given');
select is((select count(*)::int from public.locations where name = 'Storefront'), 0, 'and not the others');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000005', 'gina@example.test');
select is(public.accept_invitations(), 0, 'someone with a different email gets nothing');
select is((select count(*)::int from public.items), 0, 'and sees nothing');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000007', 'ivan@example.test');
select is(public.accept_invitations(), 0, 'an expired invitation is not accepted');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-0000000000e1', 'anon@example.test', true);
select is(public.accept_invitations(), 0, 'an anonymous session never accepts an invitation');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-0000000000e1', null, true);
select throws_ok($$ select public.create_organization('Sneaky') $$, '42501', null, 'an anonymous session cannot create an organization');
reset role;

-- A removed member can be invited back.
update public.memberships set revoked_at = now() where user_id = 'a0000000-0000-0000-0000-000000000002';
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select lives_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'bob@example.test', 'staff') $$,
  'a removed member can be invited again');
reset role;
select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select is(public.accept_invitations(), 1, 'and returns on signing in');
select is((select role from public.memberships where user_id = 'a0000000-0000-0000-0000-000000000002'), 'staff', 'with the new role');
select is((select revoked_at from public.memberships where user_id = 'a0000000-0000-0000-0000-000000000002'), null, 'and access is restored');
reset role;

-- ---------------------------------------------------------------------------
-- An organization always keeps an admin
-- ---------------------------------------------------------------------------

select throws_ok($$ update public.memberships set role = 'staff' where user_id = 'a0000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'the only admin cannot be demoted');
select throws_ok($$ update public.memberships set revoked_at = now() where user_id = 'a0000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'the only admin cannot be removed');
select throws_ok($$ delete from public.memberships where user_id = 'a0000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'the only admin cannot be deleted');
update public.memberships set role = 'admin' where user_id = 'a0000000-0000-0000-0000-000000000004';
select lives_ok($$ update public.memberships set role = 'staff' where user_id = 'a0000000-0000-0000-0000-000000000001' $$,
  'an admin can step down once another admin exists');
update public.memberships set role = 'admin' where user_id = 'a0000000-0000-0000-0000-000000000001';

-- ---------------------------------------------------------------------------
-- Shared-tablet stations
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
insert into public.tt_results values ('st1', public.create_station('b0000000-0000-0000-0000-00000000000a', 'Front tablet'));
select matches((select res ->> 'code' from public.tt_results where name = 'st1'), '^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$',
  'a station gets a one-time code');
select is((select count(*)::int from public.stations where code_hash = (select res ->> 'code' from public.tt_results where name = 'st1')), 0,
  'the plain code is not stored');
select isnt((select code_hash from public.stations limit 1), null, 'only a hash of the code is stored');
select throws_ok($$ select public.create_station('b0000000-0000-0000-0000-00000000000a', '  ') $$, '23514', null, 'a station needs a name');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select throws_ok($$ select public.create_station('b0000000-0000-0000-0000-00000000000a', 'Rogue tablet') $$, '42501', null,
  'staff cannot create stations (admins only)');
select is((select count(*)::int from public.stations), 0, 'non-admins cannot see stations');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-0000000000e1', null, true);
select throws_ok($$ select public.redeem_station_code('0000-0000-0000') $$, '23514', null, 'a wrong code is refused');
select lives_ok(format($$ select public.redeem_station_code(%L) $$, upper((select res ->> 'code' from public.tt_results where name = 'st1'))),
  'the right code is accepted, in any case');
select is((select role from public.memberships where user_id = 'a0000000-0000-0000-0000-0000000000e1'), 'station', 'the tablet becomes a station');
select is((select display_name from public.memberships where user_id = 'a0000000-0000-0000-0000-0000000000e1'), 'Front tablet', 'named after the tablet');
reset role;
select is((select code_hash from public.stations where user_id = 'a0000000-0000-0000-0000-0000000000e1'), null, 'a used code is wiped');

select pg_temp.act_as('a0000000-0000-0000-0000-0000000000e2', null, true);
select throws_ok(format($$ select public.redeem_station_code(%L) $$, (select res ->> 'code' from public.tt_results where name = 'st1')),
  '23514', null, 'a code works only once');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004', 'dave@example.test');
select throws_ok($$ select public.redeem_station_code('0000-0000-0000') $$, '42501', null, 'a personal account cannot redeem a station code');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
insert into public.tt_results values ('st2', public.create_station('b0000000-0000-0000-0000-00000000000a', 'Back tablet'));
reset role;
update public.stations set code_expires_at = now() - interval '1 minute' where name = 'Back tablet';
select pg_temp.act_as('a0000000-0000-0000-0000-0000000000e2', null, true);
select throws_ok(format($$ select public.redeem_station_code(%L) $$, (select res ->> 'code' from public.tt_results where name = 'st2')),
  '23514', null, 'an expired code is refused');
reset role;

-- What a station may do
select pg_temp.act_as('a0000000-0000-0000-0000-0000000000e1', null, true);
select is((select count(*)::int from public.items), 1, 'a station can see items');
select set_config('request.headers',
  json_build_object('x-helper-b64', encode(convert_to('Sam ☺ Shift 1', 'UTF8'), 'base64'))::text, true);
insert into public.tt_results values ('rec', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":5,"location_id":"c0000000-0000-0000-0000-00000000000a"}]'));
select is((select helper_name from public.transactions where id = (select (res ->> 'transaction_id')::uuid from public.tt_results where name = 'rec')),
  'Sam ☺ Shift 1', 'the helper name at a station is recorded');
select set_config('request.headers', '{}', true);
insert into public.tt_results values ('rec2', public.post_receive(
  'b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000a"}]'));
select is((select helper_name from public.transactions where id = (select (res ->> 'transaction_id')::uuid from public.tt_results where name = 'rec2')),
  null, 'no helper name is recorded when none is given');
select is((select count(*)::int from public.audit_log), 0, 'a station cannot read the audit log');
select is((select count(*)::int from public.party_contacts), 0, 'a station cannot read donor contacts');
select is((select count(*)::int from public.invitations), 0, 'a station cannot read invitations');
select is((select count(*)::int from public.stations), 0, 'a station cannot read stations');
select throws_ok($$ select public.invite_member('b0000000-0000-0000-0000-00000000000a', 'q@example.test', 'staff') $$, '42501', null, 'a station cannot invite');
select throws_ok($$ select public.create_station('b0000000-0000-0000-0000-00000000000a', 'Another') $$, '42501', null, 'a station cannot create stations');
reset role;

-- Revoking a station cuts it off at once
select pg_temp.act_as('a0000000-0000-0000-0000-000000000002', 'bob@example.test');
select throws_ok(format($$ select public.revoke_station('b0000000-0000-0000-0000-00000000000a', %L) $$,
  (select id from public.stations where name = 'Front tablet')), '42501', null, 'staff cannot revoke a station');
reset role;
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', 'alice@example.test');
select lives_ok(format($$ select public.revoke_station('b0000000-0000-0000-0000-00000000000a', %L) $$,
  (select id from public.stations where name = 'Front tablet')), 'an admin can revoke a station');
select throws_ok($$ select public.revoke_station('b0000000-0000-0000-0000-00000000000a', gen_random_uuid()) $$, '23514', null, 'an unknown tablet is refused');
reset role;
select pg_temp.act_as('a0000000-0000-0000-0000-0000000000e1', null, true);
select is((select count(*)::int from public.items), 0, 'a revoked station sees nothing');
select throws_ok($$ select public.post_receive('b0000000-0000-0000-0000-00000000000a', gen_random_uuid(),
  '[{"item_id":"e0000000-0000-0000-0000-00000000000a","quantity":1,"location_id":"c0000000-0000-0000-0000-00000000000a"}]') $$,
  '42501', null, 'and cannot post');
reset role;

select * from finish();
rollback;
