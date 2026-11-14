-- Load test. Adds about 90,000 fake movements to the Mamas example organization inside one transaction, times the
-- stock query (and the chart totals when they exist), then rolls everything back with an error that shows the timings.
-- Nothing is kept.
do $$
declare o uuid; cat uuid; loc uuid; t0 timestamptz; a numeric; b numeric; n int; c numeric := null;
begin
  select id into o from public.organizations where name = 'Mamas for Mamas KW';
  select id into cat from public.categories where organization_id = o and name = 'Diapers';
  select id into loc from public.locations where organization_id = o and name = 'Storefront' and archived_at is null;
  insert into public.items (organization_id, category_id, name, unit, attributes)
    select o, cat, 'Bench ' || g, 'packages', '{}'::jsonb from generate_series(1, 400) g;
  create temp table bi on commit drop as
    select id, row_number() over (order by name) as rn from public.items where organization_id = o and name like 'Bench %';
  create temp table bt on commit drop as select gen_random_uuid() as id, g as rn from generate_series(1, 30000) g;
  insert into public.transactions (id, organization_id, kind, occurred_at, created_at, client_request_id)
    select id, o, 'receive', now() - (rn || ' minutes')::interval, now() - (rn || ' minutes')::interval, gen_random_uuid() from bt;
  create temp table bl on commit drop as
    select gen_random_uuid() as id, bt.id as tid, bi.id as iid
    from bt cross join generate_series(0, 2) k join bi on bi.rn = ((bt.rn * 7 + k) % 400) + 1;
  insert into public.transaction_lines (id, organization_id, transaction_id, item_id, quantity, unit, effect, mode_at_posting, to_location_id)
    select id, o, tid, iid, 1 + (random() * 5)::int, 'packages', 'ledger', 'exact', loc from bl;
  insert into public.movements (organization_id, transaction_line_id, item_id, location_id, quantity_delta, unit)
    select o, id, iid, loc, 3, 'packages' from bl;
  analyze public.movements;
  analyze public.transaction_lines;
  analyze public.transactions;
  t0 := clock_timestamp();
  select count(*) into n from public.stock_positions where organization_id = o;
  a := extract(epoch from clock_timestamp() - t0) * 1000;
  t0 := clock_timestamp();
  select count(*) into n from public.stock_positions where organization_id = o;
  b := extract(epoch from clock_timestamp() - t0) * 1000;
  if to_regprocedure('public.trend_data(uuid,timestamptz,text)') is not null then
    t0 := clock_timestamp();
    execute 'select public.trend_data($1, null, ''America/Toronto'')' using o;
    c := extract(epoch from clock_timestamp() - t0) * 1000;
  end if;
  raise exception 'BENCH rows=% | stock_positions first=% ms, second=% ms | trend_data=% ms', n, round(a), round(b), round(c);
end $$;
