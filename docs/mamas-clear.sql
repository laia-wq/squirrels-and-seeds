-- !! ONE-TIME SCRIPT, ALREADY RUN ON 2026-11-16. DO NOT RUN AGAIN once the team has entered or imported real data:
-- !! it deletes every item, donation, donor and drive in the organization, and the ledger cannot be recovered.
--
-- Clears the made-up example data from the Mamas for Mamas KW organization so the team can start real counts.
--
-- Removes: the stock (items), everything recorded against it (donations, give-outs, counts and moves, and the
--          ledger rows and balances behind them), the drives with their targets and pledges, and the donors.
-- Keeps:   the organization, its settings, the team and open invitations, the locations and the categories.
--
-- The ledger is append-only (a guard stops any change to it), so the guards are switched off for the deletes and
-- switched back on straight after. Everything runs as one statement, so if anything goes wrong nothing is changed.
-- To put the example data back, load docs/mamas-demo.csv again (and docs/mamas-drives.sql, docs/mamas-history.sql).
do $$
declare
  o uuid;
  left_over int;
begin
  select id into o from public.organizations where name = 'Mamas for Mamas KW' and not demo_public;
  if o is null then raise exception 'organization not found'; end if;

  alter table public.movements disable trigger movements_append_only;
  alter table public.observations disable trigger observations_append_only;
  alter table public.transaction_lines disable trigger transaction_lines_append_only;
  alter table public.transactions disable trigger transactions_append_only;

  delete from public.movements where organization_id = o;
  delete from public.observations where organization_id = o;
  delete from public.transaction_lines where organization_id = o;
  delete from public.transactions where organization_id = o;

  alter table public.movements enable trigger movements_append_only;
  alter table public.observations enable trigger observations_append_only;
  alter table public.transaction_lines enable trigger transaction_lines_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  delete from public.position_balances where organization_id = o;
  delete from public.needs where organization_id = o;
  delete from public.pickups where organization_id = o;
  delete from public.follow_ups where organization_id = o;
  delete from public.pledges where organization_id = o;
  delete from public.drive_targets where organization_id = o;
  delete from public.drive_locations where organization_id = o;
  delete from public.drives where organization_id = o;
  delete from public.party_contacts where organization_id = o;
  delete from public.parties where organization_id = o;
  delete from public.items where organization_id = o;

  -- Make sure nothing was left behind
  select (select count(*) from public.items where organization_id = o)
       + (select count(*) from public.parties where organization_id = o)
       + (select count(*) from public.drives where organization_id = o)
       + (select count(*) from public.transactions where organization_id = o)
       + (select count(*) from public.movements where organization_id = o)
    into left_over;
  if left_over <> 0 then raise exception 'something was left behind (%), so nothing was changed', left_over; end if;
end $$;
