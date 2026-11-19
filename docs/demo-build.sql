-- Builds the public demo: a copy of the Mamas example organization under a neutral name (no real organization's
-- name goes on a public page), with every date moved so the history ends right now. Run it in the SQL editor.
-- To refresh the demo later, run it again: the newest copy becomes the demo and older ones are switched off.
-- Needs migration 20261115000020_public_demo.sql first.
do $$
declare
  src uuid;
  dst uuid := gen_random_uuid();
  demo_name constant text := 'Family Support Storefront (demo)';
  shift interval;
  t text;
  c record;
  collist text;
  sellist text;
  tbls text[] := array[
    'org_settings', 'locations', 'location_areas', 'categories', 'programs', 'items', 'parties', 'party_contacts',
    'drives', 'drive_locations', 'drive_targets', 'pledges', 'pickups', 'follow_ups', 'needs',
    'transactions', 'transaction_lines', 'movements', 'observations'];
begin
  select id into src from public.organizations where name = 'Mamas for Mamas KW' and not demo_public;
  if src is null then
    raise exception 'The Mamas example organization was not found';
  end if;

  shift := now() - greatest(
    (select max(created_at) from public.transactions where organization_id = src),
    (select max(created_at) from public.movements where organization_id = src),
    (select max(observed_at) from public.observations where organization_id = src));

  -- Every row gets a new id; this remembers old -> new so references can follow.
  create temp table idmap (old uuid primary key, new uuid not null default gen_random_uuid()) on commit drop;
  foreach t in array tbls loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = t and column_name = 'id' and data_type = 'uuid') then
      execute format('insert into idmap (old) select id from public.%I where organization_id = $1', t) using src;
    end if;
  end loop;

  -- Who did something (a sign-in account) is not copied.
  create temp table authcols on commit drop as
    select cl.relname as tn, a.attname as cn
    from pg_constraint k
    join pg_class cl on cl.oid = k.conrelid
    join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    where k.contype = 'f' and k.confrelid = 'auth.users'::regclass and array_length(k.conkey, 1) = 1;

  update public.organizations set demo_public = false where demo_public;
  insert into public.organizations (id, name, demo_public) values (dst, demo_name, true);

  foreach t in array tbls loop
    collist := '';
    sellist := '';
    for c in
      select column_name as cn, data_type as dt
      from information_schema.columns
      where table_schema = 'public' and table_name = t
      order by ordinal_position
    loop
      collist := collist || quote_ident(c.cn) || ',';
      sellist := sellist || case
        when c.cn = 'organization_id' then '$2'
        when exists (select 1 from authcols a where a.tn = t and a.cn = c.cn) then 'null'
        when c.dt = 'uuid' then format('coalesce((select m.new from idmap m where m.old = s.%I), s.%I)', c.cn, c.cn)
        when c.dt = 'timestamp with time zone' then format('s.%I + $3', c.cn)
        when c.dt = 'date' then format('(s.%I + $3)::date', c.cn)
        else format('s.%I', c.cn)
      end || ',';
    end loop;
    execute format('insert into public.%I (%s) select %s from public.%I s where s.organization_id = $1',
                   t, rtrim(collist, ','), rtrim(sellist, ','), t)
      using src, dst, shift;
  end loop;
end $$;
