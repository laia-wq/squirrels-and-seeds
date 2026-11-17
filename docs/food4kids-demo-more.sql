-- DEMO ONLY. Adds 13 weeks of made-up weekly drop-offs (with estimated values) and give-outs to the
-- "Food4Kids Waterloo Region (demo)" organization so the History and trend charts have something to show.
-- Run it once, after docs/food4kids-demo.sql. Every item ends with exactly the stock it has now.
-- It stops with an error, changing nothing, if it has already been run or if any item's stock would change.
do $$
declare
  uid uuid;
  o uuid;
  d1 uuid;
  par uuid[];
  wn int;
  tid uuid;
  lines jsonb;
  n int;
begin
  select id into uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  select id into o from public.organizations where name = 'Food4Kids Waterloo Region (demo)' and not demo_public;
  if uid is null or o is null then raise exception 'owner account or demo organization not found'; end if;
  if exists (select 1 from public.transactions where organization_id = o and note = 'Weekly drop-off') then
    raise exception 'The extra history was already added';
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);

  select id into d1 from public.drives where organization_id = o and name = 'Fall Food Drive';
  select array_agg(id order by name) into par from public.parties where organization_id = o;

  create temp table before_bal on commit drop as
    select i.id as item_id, coalesce((select sum(quantity_delta) from public.movements m where m.item_id = i.id), 0) as q
    from public.items i where i.organization_id = o;

  -- item, price per unit (CAD), total received over the 13 weeks
  create temp table prices (name text, price numeric, rtot int) on commit drop;
  insert into prices values
    ('Oatmeal packets', 0.75, 90), ('Cereal', 4.50, 120), ('Pasta', 2.00, 160), ('Macaroni and cheese', 1.50, 140),
    ('Canned tuna', 2.25, 110), ('Canned beans', 1.75, 110), ('Canned soup', 2.00, 90), ('Pasta sauce', 3.00, 60),
    ('Granola bars', 4.00, 70), ('Fruit cups', 4.00, 180), ('Applesauce cups', 4.00, 90), ('Crackers', 3.50, 60),
    ('Shelf-stable milk', 2.00, 120), ('Juice boxes', 5.00, 60);

  perform setseed(0.37);
  create temp table wk on commit drop as
  with base as (
    select i.id as item_id, i.name, i.unit, p.price, p.rtot,
           (select m.location_id from public.movements m where m.item_id = i.id limit 1) as loc,
           g.w,
           (0.6 + random() * 0.8) * case when g.w >= 9 then 1.7 else 1 end as win,
           (0.7 + random() * 0.6) * (1 + 0.05 * g.w) as wout
    from public.items i
    join prices p on p.name = i.name
    cross join generate_series(0, 12) as g(w)
    where i.organization_id = o
  )
  select item_id, name, unit, price, loc, w,
         round(rtot * win / sum(win) over (partition by item_id))::int as rq,
         round(rtot * wout / sum(wout) over (partition by item_id))::int as gq,
         0 as ge
  from base;

  create temp table run (item_id uuid primary key, cr int, cg int) on commit drop;
  insert into run select distinct item_id, 0, 0 from wk;
  create temp table tx (id uuid primary key, ts timestamptz) on commit drop;

  for wn in 0..12 loop
    -- what arrived this week, then what can go out (never more than has come in, and the last week evens it out)
    update run set cr = run.cr + x.rq from wk x where x.item_id = run.item_id and x.w = wn;
    update wk set ge = case when wk.w = 12 then r.cr - r.cg else least(wk.gq, r.cr - r.cg) end
      from run r where r.item_id = wk.item_id and wk.w = wn;
    update run set cg = run.cg + x.ge from wk x where x.item_id = run.item_id and x.w = wn;

    -- drop-offs from the community groups
    select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc,
             'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price, 2), 'currency', 'CAD',
                                         'method', 'staff_estimate')))
      into lines
      from wk
      where w = wn and rq > 0
        and (wn < 9 or name not in ('Oatmeal packets', 'Canned beans', 'Canned tuna', 'Macaroni and cheese'));
    if lines is not null then
      tid := (public.post_receive(o, gen_random_uuid(), lines, party => par[1 + wn % 4], note => 'Weekly drop-off')
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + time '15:00' + random() * interval '2 hours');
    end if;

    -- during the Fall Food Drive the drive's items arrive as drive receipts
    if wn >= 9 then
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc,
               'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price, 2), 'currency', 'CAD',
                                           'method', 'staff_estimate')))
        into lines
        from wk
        where w = wn and rq > 0 and name in ('Oatmeal packets', 'Canned beans', 'Canned tuna', 'Macaroni and cheese');
      if lines is not null then
        tid := (public.post_receive(o, gen_random_uuid(), lines, party => par[1 + (wn + 1) % 4], note => 'Weekly drop-off',
                                    drive => d1) ->> 'transaction_id')::uuid;
        insert into tx values (tid, date '2026-08-24' + 7 * wn + time '16:00' + random() * interval '2 hours');
      end if;
    end if;

    -- the weekly food packages
    select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', ge, 'location_id', loc))
      into lines from wk where w = wn and ge > 0;
    if lines is not null then
      tid := (public.post_give(o, gen_random_uuid(), lines, note => 'Weekly food packages') ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '2026-08-24' + 7 * wn + case when wn = 12 then 0 else 3 end + time '19:00'
                                  + random() * interval '2 hours');
    end if;
  end loop;

  -- Give the history its real dates (the append-only guards are off only for this, then back on)
  alter table public.movements disable trigger movements_append_only;
  alter table public.transactions disable trigger transactions_append_only;
  update public.transactions t set occurred_at = x.ts, created_at = x.ts from tx x where t.id = x.id;
  update public.movements m set created_at = x.ts
    from public.transaction_lines l join tx x on x.id = l.transaction_id where m.transaction_line_id = l.id;
  alter table public.movements enable trigger movements_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  -- Every item must end exactly where it started
  select count(*) into n
  from before_bal b
  where coalesce((select sum(m.quantity_delta) from public.movements m where m.item_id = b.item_id), 0) <> b.q;
  if n <> 0 then raise exception 'Stock changed for % items, so nothing was added', n; end if;
end $$;
