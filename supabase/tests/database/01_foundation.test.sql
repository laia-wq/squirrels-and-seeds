-- Phase 0 acceptance tests: isolation, roles, ledger immutability, invariants.
-- Run with:  npm run db:test   (needs the local Supabase stack: npm run db:start)

begin;
select * from no_plan();

-- ---------------------------------------------------------------------------
-- Fixtures (inserted as the superuser, which bypasses row-level security)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'alice@example.test'),  -- admin, org A
  ('a0000000-0000-0000-0000-000000000002', 'bob@example.test'),    -- volunteer, org A
  ('a0000000-0000-0000-0000-000000000003', 'carol@example.test'),  -- admin, org B
  ('a0000000-0000-0000-0000-000000000004', 'dave@example.test'),   -- staff, org A
  ('a0000000-0000-0000-0000-000000000005', 'eve@example.test'),    -- no organization yet
  ('a0000000-0000-0000-0000-000000000006', 'sam@example.test');    -- station device, org A

insert into public.organizations (id, name) values
  ('b0000000-0000-0000-0000-00000000000a', 'Org A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Org B');

insert into public.memberships (organization_id, user_id, role) values
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000001', 'admin'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000002', 'volunteer'),
  ('b0000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-000000000003', 'admin'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000004', 'staff'),
  ('b0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000006', 'station');

insert into public.org_settings (organization_id) values
  ('b0000000-0000-0000-0000-00000000000a'),
  ('b0000000-0000-0000-0000-00000000000b');

insert into public.locations (id, organization_id, name, visibility) values
  ('c0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Storefront', 'all'),
  ('c0000000-0000-0000-0000-0000000000a1', 'b0000000-0000-0000-0000-00000000000a', 'Confidential site', 'restricted'),
  ('c0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Org B shelf', 'all');

insert into public.categories (id, organization_id, name, default_mode, default_unit) values
  ('d0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Diapers', 'exact', 'packages'),
  ('d0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'Food', 'exact', 'kg');

insert into public.items (id, organization_id, category_id, name, unit) values
  ('e0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Pampers size 3', 'packages'),
  ('e0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-00000000000b', 'Canned food', 'kg');

insert into public.parties (id, organization_id, name) values
  ('f0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'Maple Dental');
insert into public.party_contacts (party_id, organization_id, email) values
  ('f0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'front-desk@maple.example');

insert into public.transactions (id, organization_id, kind, created_by, client_request_id) values
  ('11000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a', 'receive',
   'a0000000-0000-0000-0000-000000000001', '99000000-0000-0000-0000-000000000001'),
  ('11000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'receive',
   'a0000000-0000-0000-0000-000000000003', '99000000-0000-0000-0000-000000000002'),
  ('11000000-0000-0000-0000-0000000000a2', 'b0000000-0000-0000-0000-00000000000a', 'give',
   'a0000000-0000-0000-0000-000000000001', '99000000-0000-0000-0000-000000000003');

insert into public.transaction_lines
  (id, organization_id, transaction_id, item_id, quantity, unit, effect, mode_at_posting, to_location_id)
values
  ('22000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a',
   '11000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000000a', 24, 'packages',
   'ledger', 'exact', 'c0000000-0000-0000-0000-00000000000a'),
  ('22000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b',
   '11000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-00000000000b', 50, 'kg',
   'ledger', 'exact', 'c0000000-0000-0000-0000-00000000000b');

insert into public.movements (id, organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit) values
  ('33000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000a',
   '22000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000000a',
   'c0000000-0000-0000-0000-00000000000a', 24, 'packages'),
  ('33000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b',
   '22000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-00000000000b',
   'c0000000-0000-0000-0000-00000000000b', 50, 'kg');

insert into public.observations (organization_id, item_id, location_id, kind, level) values
  ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000000a',
   'c0000000-0000-0000-0000-00000000000a', 'level', 'low');

-- Runs a write as the current role and reports how many rows it touched (RLS applies).
create function public.tt_rows_changed(stmt text) returns int language plpgsql as $$
declare n int;
begin
  execute stmt;
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function public.tt_rows_changed(text) to authenticated;

-- Act as a signed-in user; reset role afterwards with `reset role`.
create or replace function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- ---------------------------------------------------------------------------
-- Organization isolation
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000003');  -- carol, admin of org B

select is((select count(*)::int from public.items where organization_id = 'b0000000-0000-0000-0000-00000000000a'), 0,
  'org B admin cannot read org A items');
select is((select count(*)::int from public.movements where organization_id = 'b0000000-0000-0000-0000-00000000000a'), 0,
  'org B admin cannot read org A ledger');
select is((select count(*)::int from public.transactions where organization_id = 'b0000000-0000-0000-0000-00000000000a'), 0,
  'org B admin cannot read org A transactions');
select is((select count(*)::int from public.items), 1, 'org B admin sees exactly their own item');
select throws_ok(
  $$ insert into public.items (organization_id, category_id, name, unit)
     values ('b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Smuggled', 'packages') $$,
  '42501', null, 'org B admin cannot insert into org A');
select is(
  public.tt_rows_changed($$ update public.org_settings set currency = 'USD'
    where organization_id = 'b0000000-0000-0000-0000-00000000000a' $$), 0,
  'org B admin cannot update org A settings');
select is(
  public.tt_rows_changed($$ delete from public.locations
    where organization_id = 'b0000000-0000-0000-0000-00000000000a' $$), 0,
  'org B admin cannot delete org A locations');
select is((select count(*)::int from public.audit_log where organization_id = 'b0000000-0000-0000-0000-00000000000a'), 0,
  'org B admin cannot read org A audit log');
reset role;

-- ---------------------------------------------------------------------------
-- Roles within an organization
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- bob, volunteer in org A

select is((select count(*)::int from public.items), 1, 'volunteer can read items');
select is((select count(*)::int from public.party_contacts), 0, 'volunteer cannot read donor contacts');
select is((select count(*)::int from public.parties), 1, 'volunteer can read donor names for receiving');
select throws_ok(
  $$ insert into public.items (organization_id, category_id, name, unit)
     values ('b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Volunteer item', 'packages') $$,
  '42501', null, 'volunteer cannot create items');
select is((select count(*)::int from public.audit_log), 0, 'volunteer cannot read the audit log');
select is(
  public.tt_rows_changed($$ update public.memberships set role = 'admin'
    where user_id = 'a0000000-0000-0000-0000-000000000002' $$), 0,
  'volunteer cannot promote themselves');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000006');  -- sam, station device
select is((select count(*)::int from public.party_contacts), 0, 'station cannot read donor contacts');
select is((select count(*)::int from public.audit_log), 0, 'station cannot read the audit log');
select throws_ok(
  $$ insert into public.locations (organization_id, name) values ('b0000000-0000-0000-0000-00000000000a', 'Rogue') $$,
  '42501', null, 'station cannot create locations');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');  -- dave, staff in org A
select is((select count(*)::int from public.party_contacts), 1, 'staff can read donor contacts');
select lives_ok(
  $$ insert into public.items (organization_id, category_id, name, unit)
     values ('b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', 'Staff item', 'packages') $$,
  'staff can create items');
select is((select count(*)::int from public.audit_log), 0, 'staff cannot read the audit log (admins only)');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');  -- alice, admin in org A
select cmp_ok((select count(*)::int from public.audit_log), '>', 0, 'admin can read the audit log');
select lives_ok(
  $$ update public.org_settings set checkout_policy = 'block'
     where organization_id = 'b0000000-0000-0000-0000-00000000000a' $$,
  'admin can change settings');
reset role;

-- ---------------------------------------------------------------------------
-- Location visibility
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');  -- volunteer
select is((select count(*)::int from public.locations where name = 'Confidential site'), 0,
  'restricted location is hidden from a member without access');
select is((select count(*)::int from public.locations where name = 'Storefront'), 1,
  'open location is visible');
reset role;

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.locations where name = 'Confidential site'), 1,
  'admin sees restricted locations');
reset role;

update public.memberships set allowed_location_ids = array['c0000000-0000-0000-0000-0000000000a1']::uuid[]
  where user_id = 'a0000000-0000-0000-0000-000000000004';
select pg_temp.act_as('a0000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.locations where name = 'Confidential site'), 1,
  'member with the location on their allowed list sees it');
select is((select count(*)::int from public.locations where name = 'Storefront'), 0,
  'allowed list also limits which open locations are visible');
reset role;

-- A restricted location's stock must not leak through the ledger.
insert into public.transaction_lines
  (organization_id, transaction_id, item_id, quantity, unit, effect, mode_at_posting, to_location_id)
values ('b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-00000000000a',
  'e0000000-0000-0000-0000-00000000000a', 5, 'packages', 'ledger', 'exact',
  'c0000000-0000-0000-0000-0000000000a1');
insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit)
select organization_id, id, item_id, to_location_id, quantity, unit
from public.transaction_lines where to_location_id = 'c0000000-0000-0000-0000-0000000000a1';

select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.movements where location_id = 'c0000000-0000-0000-0000-0000000000a1'), 0,
  'ledger rows at a restricted location are hidden from a volunteer');
select is((select count(*)::int from public.transaction_lines where to_location_id = 'c0000000-0000-0000-0000-0000000000a1'), 0,
  'transaction lines at a restricted location are hidden from a volunteer');
reset role;

-- ---------------------------------------------------------------------------
-- The ledger is append-only
-- ---------------------------------------------------------------------------

select throws_ok(
  $$ update public.movements set quantity_delta = 999 where id = '33000000-0000-0000-0000-00000000000a' $$,
  '23001', null, 'even the superuser cannot update a ledger row');
select throws_ok(
  $$ delete from public.movements where id = '33000000-0000-0000-0000-00000000000a' $$,
  '23001', null, 'even the superuser cannot delete a ledger row');
select throws_ok(
  $$ update public.transaction_lines set quantity = 1 where id = '22000000-0000-0000-0000-00000000000a' $$,
  '23001', null, 'transaction lines cannot be edited');
select throws_ok(
  $$ delete from public.observations $$,
  '23001', null, 'observations cannot be deleted');

select pg_temp.act_as('a0000000-0000-0000-0000-000000000001');
select throws_ok(
  $$ update public.movements set quantity_delta = 999 $$,
  '42501', null, 'an admin has no update privilege on the ledger');
select throws_ok(
  $$ insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit)
     values ('b0000000-0000-0000-0000-00000000000a', '22000000-0000-0000-0000-00000000000a',
             'e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', 100, 'packages') $$,
  '42501', null, 'clients cannot write ledger rows directly');
select throws_ok(
  $$ insert into public.transactions (organization_id, kind, client_request_id)
     values ('b0000000-0000-0000-0000-00000000000a', 'receive', gen_random_uuid()) $$,
  '42501', null, 'clients cannot write transactions directly');
reset role;

-- ---------------------------------------------------------------------------
-- Invariants
-- ---------------------------------------------------------------------------

select throws_ok(
  $$ insert into public.transaction_lines
       (organization_id, transaction_id, item_id, quantity, unit, effect)
     values ('b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-00000000000a',
             'e0000000-0000-0000-0000-00000000000a', 3, 'bottles', 'history') $$,
  '23514', null, 'a quantity must use the unit of its item');
select throws_ok(
  $$ insert into public.transaction_lines
       (organization_id, transaction_id, description, quantity, effect)
     values ('b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-00000000000a',
             '3 bags', 3, 'history') $$,
  '23514', null, 'a quantity may not be stored without a unit');
select throws_ok(
  $$ insert into public.transaction_lines
       (organization_id, transaction_id, description, effect, value_status, value_amount)
     values ('b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-0000000000a2',
             'Estimated bag', 'history', 'estimated', 40) $$,
  '23514', null, 'estimated value is rejected on a give-out line');
select lives_ok(
  $$ insert into public.transaction_lines
       (organization_id, transaction_id, description, effect, value_status, value_amount, value_method, value_currency)
     values ('b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-00000000000a',
             '4 bags mixed', 'history', 'estimated', 40, 'staff_estimate', 'CAD') $$,
  'estimated value is accepted on a receipt line');
select throws_ok(
  $$ insert into public.transaction_lines
       (organization_id, transaction_id, effect, quantity, unit)
     values ('b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-00000000000a', 'history', 1, 'packages') $$,
  '23514', null, 'a line must say what it is');
select throws_ok(
  $$ insert into public.transaction_lines
       (organization_id, transaction_id, description, quantity, unit, effect)
     values ('b0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-00000000000a',
             'Mystery', 5, 'packages', 'ledger') $$,
  '23514', null, 'a ledger line needs an item');
select throws_ok(
  $$ insert into public.transactions (organization_id, kind, client_request_id)
     values ('b0000000-0000-0000-0000-00000000000a', 'receive', '99000000-0000-0000-0000-000000000001') $$,
  '23505', null, 'a repeated client request id is rejected as a duplicate submission');
select throws_ok(
  $$ insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit)
     values ('b0000000-0000-0000-0000-00000000000a', '22000000-0000-0000-0000-00000000000a',
             'e0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000b', 1, 'packages') $$,
  '23514', null, 'a movement cannot point at another organization''s location');
select throws_ok(
  $$ insert into public.observations (organization_id, item_id, location_id, kind)
     values ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000000a',
             'c0000000-0000-0000-0000-00000000000a', 'level') $$,
  '23514', null, 'a level observation must carry a level (unknown is explicit, never blank)');
select throws_ok(
  $$ insert into public.transactions (organization_id, kind, client_request_id, reverses_id)
     values ('b0000000-0000-0000-0000-00000000000a', 'correct', gen_random_uuid(), '11000000-0000-0000-0000-00000000000a'),
            ('b0000000-0000-0000-0000-00000000000a', 'correct', gen_random_uuid(), '11000000-0000-0000-0000-00000000000a') $$,
  '23505', null, 'a transaction can be reversed only once');

-- ---------------------------------------------------------------------------
-- Creating an organization, anonymous access, revoked members
-- ---------------------------------------------------------------------------

select pg_temp.act_as('a0000000-0000-0000-0000-000000000005');  -- eve, brand new
select is((select count(*)::int from public.organizations), 0, 'a new user sees no organizations');
select lives_ok($$ select public.create_organization('Eve''s Shelter', 'Eve') $$, 'a new user can create an organization');
select is((select count(*)::int from public.organizations), 1, 'the creator sees their new organization');
select is((select role from public.memberships limit 1), 'admin', 'the creator becomes admin');
select is((select count(*)::int from public.org_settings), 1, 'default settings are created with the organization');
select is((select count(*)::int from public.items), 0, 'the new organization starts empty and sees nobody else''s data');
reset role;

set local role anon;
select throws_ok($$ select * from public.items $$, '42501', null, 'anonymous visitors cannot read items');
select throws_ok($$ select public.create_organization('Anon org') $$, '42501', null, 'anonymous visitors cannot create organizations');
reset role;

update public.memberships set revoked_at = now() where user_id = 'a0000000-0000-0000-0000-000000000002';
select pg_temp.act_as('a0000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.items), 0, 'a revoked member loses access immediately');
reset role;

select * from finish();
rollback;
