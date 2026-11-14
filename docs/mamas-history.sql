-- DEMO ONLY. Gives the Mamas for Mamas KW example organization three months of made-up history
-- (Aug 17 to Nov 12, 2026) that ends at the same stock it has today. It rewrites only that organization's
-- ledger rows, and switches the append-only guards off and back on inside one transaction.
do $$
declare
  o uuid; loc uuid; d_winter uuid; d_school uuid;
  i record; t record; r record;
  q int; s0 int; tot_g int; need int; remaining int; amt int; k int; extra int;
  tid uuid; lid uuid; ts timestamptz;
begin
  select id into o from public.organizations where name = 'Mamas for Mamas KW';
  if o is null then raise exception 'organization not found'; end if;
  select id into loc from public.locations where organization_id = o and name = 'Storefront' and archived_at is null;
  select id into d_winter from public.drives where organization_id = o and name = 'Winter Warm-Up Drive';
  select id into d_school from public.drives where organization_id = o and name = 'Back to School Baby Basics';

  create temp table fin on commit drop as
    select m.item_id, sum(m.quantity_delta)::int as q, it.name from public.movements m
    join public.items it on it.id = m.item_id where m.organization_id = o group by m.item_id, it.name having sum(m.quantity_delta) > 0;
  create temp table ev (item_id uuid, kind text, day date, qty int, drive uuid) on commit drop;
  perform setseed(0.42);

  for i in select * from fin loop
    q := i.q;
    extra := 0;
    if i.name in ('Winter jackets') then extra := 6; elsif i.name = 'Snowsuits' then extra := 3; elsif i.name = 'Hats and mittens' then extra := 12; end if;
    if i.name = 'Baby wipes' then extra := 40; elsif i.name = 'Baby food pouches' then extra := 20; end if;
    if extra > 0 then
      if i.name in ('Winter jackets', 'Snowsuits', 'Hats and mittens') then
        insert into ev values (i.item_id, 'receive', date '2026-11-04', extra, d_winter);
      else
        insert into ev values (i.item_id, 'receive', date '2026-09-08', extra, d_school);
      end if;
    end if;

    if q - extra < 2 then s0 := greatest(q - extra, 0);
    elsif q - extra < 5 then s0 := q - extra - 1;
      insert into ev values (i.item_id, 'receive', date '2026-08-17' + (7 * (1 + floor(random() * 11)))::int, 1, null);
    else
      s0 := greatest(round(q * 0.55)::int - extra, 0);
      tot_g := 0;
      for k in 1..6 loop
        amt := least(greatest(1, floor(q * 0.3 / 6 * (0.4 + random() * 1.2))::int), s0 - tot_g);
        if amt > 0 then
          tot_g := tot_g + amt;
          insert into ev values (i.item_id, 'give', date '2026-08-17' + (1 + floor(random() * 83))::int, amt, null);
        end if;
      end loop;
      need := q - s0 - extra + tot_g;
      remaining := greatest(need, 0);
      for k in 1..4 loop
        if k = 4 then amt := remaining; else amt := floor(remaining * (0.2 + random() * 0.3))::int; end if;
        remaining := remaining - amt;
        if amt > 0 then
          insert into ev values (i.item_id, 'receive', date '2026-08-17' + (1 + floor(random() * 83))::int, amt, null);
        end if;
      end loop;
    end if;
    if s0 > 0 then insert into ev values (i.item_id, 'open', date '2026-08-17', s0, null); end if;
    insert into ev values (i.item_id, 'check', date '2026-11-12', q, null);
  end loop;

  alter table public.movements disable trigger movements_append_only;
  alter table public.transaction_lines disable trigger transaction_lines_append_only;
  alter table public.transactions disable trigger transactions_append_only;
  delete from public.movements where organization_id = o;
  delete from public.transaction_lines where organization_id = o;
  delete from public.transactions where organization_id = o;
  alter table public.movements enable trigger movements_append_only;
  alter table public.transaction_lines enable trigger transaction_lines_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  for t in select distinct kind, day, drive from ev order by day, kind loop
    tid := gen_random_uuid();
    ts := (t.day + time '10:00') + random() * interval '6 hours';
    insert into public.transactions (id, organization_id, kind, occurred_at, created_at, client_request_id, note, drive_id)
    values (tid, o, case when t.kind in ('open', 'check') then 'count' else t.kind end, ts, ts, gen_random_uuid(),
            case when t.kind = 'open' then 'Opening count (CSV import)' end, t.drive);
    for r in
      select e.item_id, e.qty, it.unit, it.category_id from ev e join public.items it on it.id = e.item_id
      where e.kind = t.kind and e.day = t.day and e.drive is not distinct from t.drive
    loop
      lid := gen_random_uuid();
      insert into public.transaction_lines (id, organization_id, transaction_id, item_id, category_id, quantity, unit, effect, mode_at_posting,
                                            to_location_id, from_location_id, expected_quantity)
      values (lid, o, tid, r.item_id, r.category_id, r.qty, r.unit, 'ledger', 'exact',
              case when t.kind = 'give' then null else loc end,
              case when t.kind = 'give' then loc else null end,
              case t.kind when 'open' then 0 when 'check' then r.qty end);
      if t.kind <> 'check' then
        insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit, created_at)
        values (o, lid, r.item_id, loc, case when t.kind = 'give' then -r.qty else r.qty end, r.unit, ts);
      end if;
    end loop;
  end loop;
end $$;
