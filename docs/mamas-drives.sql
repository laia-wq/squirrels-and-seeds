-- Example drives for the Mamas for Mamas KW demo organization (made-up organizers and numbers).
do $$
declare
  o uuid;
  p1 uuid; p2 uuid; p3 uuid;
  d1 uuid; d2 uuid; d3 uuid;
begin
  select id into o from public.organizations where name = 'Mamas for Mamas KW';
  if o is null then raise exception 'organization not found'; end if;

  insert into public.parties (organization_id, name, type) values (o, 'Maple Street Elementary (example)', 'organizer') returning id into p1;
  insert into public.parties (organization_id, name, type) values (o, 'Kitchener Parents Network (example)', 'organizer') returning id into p2;
  insert into public.parties (organization_id, name, type) values (o, 'Sunrise Community Church (example)', 'organizer') returning id into p3;

  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Winter Warm-Up Drive', p1, date '2026-11-02', date '2026-12-11', 'open',
          'Coats, snowsuits and mittens for babies and toddlers. Drop-off box in the school lobby.') returning id into d1;
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Diaper Drive', p2, date '2027-01-11', date '2027-02-05', 'planned',
          'Online sign-up. Any brand, sizes newborn to 5 are needed most.') returning id into d2;
  insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note)
  values (o, 'Back to School Baby Basics', p3, date '2026-08-17', date '2026-09-18', 'closed',
          'Wipes, formula and baby food collected after Sunday services.') returning id into d3;

  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, d1, i.id, v.q, i.unit from (values ('Winter jackets', 40), ('Snowsuits', 20), ('Hats and mittens', 60)) v(n, q)
  join public.items i on i.organization_id = o and i.name = v.n and i.archived_at is null;

  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, d2, c.id, 300, 'packages' from public.categories c where c.organization_id = o and c.name = 'Diapers';

  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, d3, i.id, v.q, i.unit from (values ('Baby wipes', 120), ('Baby food pouches', 150)) v(n, q)
  join public.items i on i.organization_id = o and i.name = v.n and i.archived_at is null;

  insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on, status)
  values (o, d1, p1, 'Winter jackets from the school families', 25, 'pieces', date '2026-12-11', 'promised'),
         (o, d1, p3, 'Hats and mittens knitted by the church group', 30, 'pieces', date '2026-12-06', 'promised'),
         (o, d2, p2, 'Diapers, sizes 3 to 5', 120, 'packages', date '2027-02-05', 'promised');
end $$;
