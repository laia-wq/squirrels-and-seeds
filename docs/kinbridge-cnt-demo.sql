-- DEMO ONLY. Adds a "Cambridge Neighborhood Table" PROGRAM to the private "KinBridge" EXAMPLE organization (the +kinbridge
-- sign-in), so the program feature, best-before dates and "frozen on" dates can be shown. Made-up data throughout.
--   * the program, two kitchen places (fridge, freezer), and its own food items (separate from the general ones)
--   * 13 weeks of Monday food deliveries (in pounds and portions) with best-before and frozen dates, and weekly meals served
--   * a drive for the program, a couple of needs, and batches near their best-before date so the Home screen has something to check
-- Run it once, after docs/kinbridge-demo-full.sql. It refuses to run twice, or on any organization but the +kinbridge example.
do $$
declare
  o uuid; uid uuid; uemail text; res jsonb; prog uuid;
  fr uuid; fz uuid; km uuid;
  d_thanks uuid; d_hol uuid;
  p1 uuid; p2 uuid; p3 uuid; par uuid[]; ndon int;
  wn int; rec record; grp record; gi int; tid uuid; lines jsonb; pid uuid; did uuid; n int;
begin
  select id into o from public.organizations where name = 'KinBridge' and not demo_public;
  if o is null then raise exception 'KinBridge example organization not found'; end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null order by created_at limit 1;
  if uemail is distinct from 'laia.lehmanngimenez+kinbridge@gmail.com' then
    raise exception 'This is not the +kinbridge example organization, so nothing was changed';
  end if;
  if exists (select 1 from public.programs where organization_id = o and lower(name) = 'cambridge neighborhood table') then
    raise exception 'The Cambridge Neighborhood Table program already exists';
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);

  insert into public.programs (organization_id, name, note)
    values (o, 'Cambridge Neighborhood Table', 'Community meals. Funded separately, so its food stays separate') returning id into prog;
  select id into km from public.locations where organization_id = o and name = 'Kinbridge Main';
  insert into public.locations (organization_id, name) values (o, 'Kitchen fridge') returning id into fr;
  insert into public.locations (organization_id, name) values (o, 'Kitchen freezer') returning id into fz;
  update public.org_settings set receive_fields = jsonb_build_object('donor', 'optional', 'level', 'optional', 'where', 'optional',
      'minimum', 'optional', 'expiry', 'optional', 'frozen', 'optional') where organization_id = o;

  create temp table locmap (code text, id uuid, name text) on commit drop;
  insert into locmap values ('KM', km, 'Kinbridge Main'), ('FR', fr, 'Kitchen fridge'), ('FZ', fz, 'Kitchen freezer');

  -- item, unit, minimum, place, opening count, total received, ending count, value per unit (CAD), shelf life in days,
  -- whether it is frozen on arrival, which drive collects it
  create temp table stock (cat text, name text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, shelf int, frz boolean, drv text) on commit drop;
  insert into stock values
    ('Food', 'Chicken thighs', 'lb', 40, 'FZ', 70, 300, 85, 4.50, 180, true, ''),
    ('Food', 'Ground beef', 'lb', 30, 'FZ', 45, 220, 28, 6.00, 180, true, ''),
    ('Food', 'Carrots', 'lb', 40, 'FR', 55, 260, 70, 1.20, 21, false, 'thanks'),
    ('Food', 'Potatoes', 'lb', 60, 'KM', 90, 400, 110, 0.90, 60, false, 'thanks'),
    ('Food', 'Milk', 'liters', 20, 'FR', 30, 180, 18, 1.60, 10, false, ''),
    ('Food', 'Eggs', 'dozen', 15, 'FR', 20, 90, 16, 4.00, 28, false, ''),
    ('Food', 'Rice', 'lb', 50, 'KM', 80, 260, 95, 1.40, 365, false, ''),
    ('Food', 'Pasta', 'lb', 40, 'KM', 55, 210, 48, 1.80, 365, false, ''),
    ('Food', 'Canned tomatoes', 'cans', 60, 'KM', 120, 400, 140, 1.50, 540, false, 'thanks'),
    ('Food', 'Bread', 'loaves', 20, 'FZ', 35, 120, 28, 3.00, 90, true, ''),
    ('Prepared meals', 'Vegetable chili', 'portions', 20, 'FZ', 40, 150, 38, 3.50, 120, true, ''),
    ('Prepared meals', 'Chicken and rice', 'portions', 20, 'FZ', 30, 140, 22, 3.50, 120, true, ''),
    ('Prepared meals', 'Pasta bake', 'portions', 15, 'FR', 12, 90, 12, 3.00, 5, false, '');

  res := public.import_items(o, (
    select jsonb_agg(jsonb_build_object('category', s.cat, 'name', s.name, 'unit', s.unit, 'minimum', s.minimum,
                                        'location', m.name, 'quantity', s.opening, 'program', 'Cambridge Neighborhood Table'))
    from stock s join locmap m on m.code = s.loc));
  if (res ->> 'ok')::boolean is not true then raise exception 'Import failed: %', res; end if;

  -- What one is worth, and what one weighs (pieces are given a weight so the charts can show pounds)
  update public.items i set unit_value = s.price,
      piece_weight = case s.unit when 'cans' then 0.9 when 'dozen' then 1.5 when 'loaves' then 1.2 when 'portions' then 1.0 when 'liters' then 2.2 end,
      piece_weight_unit = case when s.unit in ('cans', 'dozen', 'loaves', 'portions', 'liters') then 'lb' end
    from stock s where i.organization_id = o and i.program_id = prog and i.name = s.name;

  insert into public.parties (organization_id, name, type) values (o, 'Cambridge Farmers Market (example)', 'donor') returning id into p1;
  insert into public.parties (organization_id, name, type) values (o, 'Grand River Grocers (example)', 'donor') returning id into p2;
  insert into public.parties (organization_id, name, type) values (o, 'Hespeler Bakery (example)', 'donor') returning id into p3;
  select array_agg(id order by name) into par from public.parties where id in (p1, p2, p3);
  ndon := array_length(par, 1);

  insert into public.drives (organization_id, name, starts_on, ends_on, status, note, program_id)
  values (o, 'Thanksgiving Community Meal Drive', date '2026-10-05', date '2026-10-16', 'closed',
          'Vegetables and canned goods for the Thanksgiving community meal.', prog) returning id into d_thanks;
  insert into public.drives (organization_id, name, starts_on, ends_on, status, note, program_id)
  values (o, 'Holiday Meals Drive', date '2026-11-23', date '2026-12-18', 'planned',
          'Ingredients and prepared meals for the holiday community meals.', prog) returning id into d_hol;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, d_thanks, i.id, v.q, i.unit
  from (values ('Potatoes', 120), ('Carrots', 80), ('Canned tomatoes', 100)) v(n, q)
  join public.items i on i.organization_id = o and i.program_id = prog and i.name = v.n;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, d_hol, i.id, v.q, i.unit
  from (values ('Chicken thighs', 120), ('Rice', 100), ('Vegetable chili', 60)) v(n, q)
  join public.items i on i.organization_id = o and i.program_id = prog and i.name = v.n;

  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note)
  select o, i.id, v.urg, v.q, i.unit, true, 'open', v.note
  from (values ('Milk', 'urgent', 60, 'Only a few days of milk left'),
               ('Ground beef', 'normal', 50, 'Below the amount we keep'),
               ('Pasta bake', 'normal', 40, 'Meals for the freezer')) v(n, urg, q, note)
  join public.items i on i.organization_id = o and i.program_id = prog and i.name = v.n;

  -- Thirteen Mondays of deliveries (Aug 24 to Nov 16), and the meals served each week
  perform setseed(0.29);
  create temp table wk on commit drop as
  with base as (
    select i.id as item_id, lm.id as loc_id, s.name, s.price, s.shelf, s.frz, s.opening, s.fin, s.rtot,
           gs.w,
           case when s.drv = 'thanks' and gs.w in (6, 7) then 'thanks' else 'none' end as eff,
           (0.7 + random() * 0.6) * case when s.drv = 'thanks' and gs.w in (6, 7) then 3.0 else 1 end as win,
           (0.8 + random() * 0.4) * (1 + 0.03 * gs.w) as wout
    from stock s
    join public.items i on i.organization_id = o and i.program_id = prog and i.name = s.name
    join locmap lm on lm.code = s.loc
    cross join generate_series(0, 12) as gs(w)
  ), step as (
    select b.*, round(b.rtot * b.win / sum(b.win) over (partition by b.item_id))::int as rq from base b
  )
  select item_id, loc_id, name, price, shelf, frz, opening, fin, w, eff, rq, wout,
         (opening + sum(rq) over (partition by item_id) - fin) as gtot, 0 as ge
  from step;
  alter table wk add column gq int;
  update wk x set gq = round(x.gtot * x.wout / t.sw)::int
    from (select item_id, sum(wout) as sw from wk group by item_id) t where t.item_id = x.item_id;
  if exists (select 1 from wk where gtot < 0) then raise exception 'A stock line would have to end above what it can reach'; end if;

  create temp table run (item_id uuid primary key, open0 int, g int, cr int, cg int) on commit drop;
  insert into run select distinct item_id, opening, gtot, 0, 0 from wk;
  create temp table tx (id uuid primary key, ts timestamptz) on commit drop;

  for wn in 0..12 loop
    update run set cr = run.cr + x.rq from wk x where x.item_id = run.item_id and x.w = wn;
    update wk set ge = case when wk.w = 12 then greatest(r.g - r.cg, 0)
                            else greatest(least(wk.gq, r.g - r.cg, r.open0 + r.cr - r.cg), 0) end
      from run r where r.item_id = wk.item_id and wk.w = wn;
    update run set cg = run.cg + x.ge from wk x where x.item_id = run.item_id and x.w = wn;

    gi := 0;
    for grp in select distinct eff from wk where w = wn and rq > 0 order by eff loop
      gi := gi + 1;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc_id,
               'expires_on', (date '2026-08-24' + 7 * wn + shelf)::text,
               'frozen_on', case when frz then (date '2026-08-24' + 7 * wn)::text end,
               'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price, 2), 'currency', 'CAD',
                                           'method', 'staff_estimate')))
        into lines from wk where w = wn and rq > 0 and eff = grp.eff;
      did := case grp.eff when 'thanks' then d_thanks else null end;
      pid := par[1 + (wn + gi) % ndon];
      tid := (public.post_receive(o, gen_random_uuid(), lines, party => pid, note => 'Monday food delivery', drive => did)
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + time '14:00' + gi * interval '20 minutes' + random() * interval '10 minutes');
    end loop;

    select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', ge, 'location_id', loc_id))
      into lines from wk where w = wn and ge > 0;
    if lines is not null then
      tid := (public.post_give(o, gen_random_uuid(), lines, note => 'Community meals served this week') ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + case when wn = 12 then 0 else 4 end + time '20:00' + random() * interval '30 minutes');
    end if;
  end loop;

  for rec in select id from public.transactions where organization_id = o and kind = 'count'
             and created_at > now() - interval '1 hour' loop
    insert into tx values (rec.id, timestamptz '2026-08-17 10:00' + random() * interval '3 hours');
  end loop;

  alter table public.movements disable trigger movements_append_only;
  alter table public.transactions disable trigger transactions_append_only;
  update public.transactions t set occurred_at = x.ts, created_at = x.ts from tx x where t.id = x.id;
  update public.movements m set created_at = x.ts
    from public.transaction_lines l join tx x on x.id = l.transaction_id where m.transaction_line_id = l.id;
  alter table public.movements enable trigger movements_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  select count(*) into n
  from stock s
  join public.items i on i.organization_id = o and i.program_id = prog and i.name = s.name
  join locmap lm on lm.code = s.loc
  where coalesce((select sum(m.quantity_delta) from public.movements m where m.item_id = i.id and m.location_id = lm.id), 0) <> s.fin;
  if n <> 0 then raise exception 'Stock does not end where it should for % lines, so nothing was changed', n; end if;
end $$;
