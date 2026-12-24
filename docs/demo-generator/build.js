// Builds a full DEMO organization (SQL for the Supabase SQL editor) from a short description (a "spec").
//   node docs/demo-generator/build.js            -> writes docs/demo-<name>.sql for every spec in docs/demo-generator/specs
//   node docs/demo-generator/build.js restore    -> only that spec
// Every demo gets: all nine standard categories (plus the organization's own), a program with its own items and drives,
// best-before and frozen dates, 13 weeks of history with estimated values, maps with named areas, "where to find it" notes,
// drives in every status with goals, pledges and follow-ups, donors with contacts, and open needs and low-stock items.
// Rules for specs are in docs/demo-generator/specs/restore.js (the first one). All names and numbers are invented.
const fs = require('fs');
const path = require('path');

const q = (s) => (s == null ? 'null' : "'" + String(s).replace(/'/g, "''") + "'");
const list = (rows, fn) => rows.map(fn).join(',\n    ');

// A stock row: category, name, variant, unit, minimum, place, opening, received in total, ending count, value per unit,
// weight per unit (lb), season, drive, group, program, shelf life (days, 0 = no date), frozen on arrival
function S(cat, name, variant, unit, min, loc, open, rtot, fin, price, wt, season, drv, grp, prog, shelf, frz) {
  return { cat, name, variant: variant || '', unit, min, loc, open, rtot, fin, price, wt, season: season || 'flat', drv: drv || '',
           grp: grp || 'main', prog: prog || '', shelf: shelf || 0, frz: !!frz };
}

const SEASONS = (col) => {
  const w = col === 'win'
    ? { winter: 'case when gs.w >= 7 then 3.0 else 0.4 end', bts: 'case when gs.w <= 3 then 4.0 else 0.25 end',
        food: 'case when gs.w >= 8 then 3.0 else 0.7 end', holiday: 'case when gs.w >= 10 then 3.5 else 0.5 end',
        move: 'case when gs.w <= 2 then 3.0 else 0.6 end', paint: 'case when gs.w <= 5 then 2.2 else 0.6 end' }
    : { winter: 'case when gs.w >= 8 then 2.5 else 0.5 end', bts: 'case when gs.w <= 4 then 3.0 else 0.3 end',
        food: '1 + 0.1 * gs.w', holiday: 'case when gs.w >= 11 then 3.0 else 0.6 end',
        move: 'case when gs.w <= 3 then 2.5 else 0.6 end', paint: 'case when gs.w <= 6 then 1.8 else 0.5 end' };
  return 'case s.season ' + Object.entries(w).map(([k, v]) => `when '${k}' then ${v}`).join(' ') + ' else 1 + 0.04 * gs.w end';
};

const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// Optional spec fields: start (the Monday the 13 weeks of history begin), lastDay (how many days into the last week
// history may go), boxes ([name, [[item, variant, quantity]]], which also marks long-lasting food as long-term stock)
// and giveFields (the org_settings.give_fields value).
function build(sp) {
  const start = sp.start || '2026-08-24';
  const lastDay = sp.lastDay == null ? 2 : sp.lastDay;
  const boxes = sp.boxes || [];
  const boxLines = boxes.flatMap(([box, lines]) => lines.map(([name, variant, qty]) => [box, name, variant, qty]));
  const lost = boxLines.filter(([, n, v]) => !sp.stock.some((s) => s.name === n && s.variant === v));
  if (lost.length) throw new Error(sp.org + ': a box holds something that is not in stock: ' + lost.map((l) => l[1]).join(', '));
  const allowed = [...new Set(['laia.lehmanngimenez@gmail.com', sp.alias, ...(sp.also || [])])].map(q).join(', ');
  const stockRows = list(sp.stock, (s) => `(${q(s.cat)}, ${q(s.name)}, ${q(s.variant)}, ${q(s.unit)}, ${s.min}, ${q(s.loc)}, ${s.open}, ${s.rtot}, ${s.fin}, ${s.price}, ${s.wt}, ${q(s.season)}, ${q(s.drv)}, ${q(s.grp)}, ${q(s.prog)}, ${s.shelf}, ${s.frz})`);
  const progs = sp.programs || [];
  const bad = sp.stock.filter((s) => s.fin > s.open + s.rtot);
  if (bad.length) throw new Error(sp.org + ': ending count above what can be reached: ' + bad.map((b) => b.name + ' ' + b.variant).join(', '));
  const locNames = Object.fromEntries(sp.locs);

  return `-- DEMO ONLY. Builds (or rebuilds) the private example organization "${sp.org}" with a full set of made-up data, so every screen
-- has something to show: ${sp.about}
-- Sign in with ${sp.alias} (an invitation is created for it). It REPLACES the organization's items, history, drives and donors.
-- It refuses to run if the organization has a member who is not on the demo list. All names and numbers are invented.
do $$
declare
  o uuid; uid uuid; uemail text; main_uid uuid; res jsonb; rec record; gr record; a record;
  wn int; gi int; dayoff int; tid uuid; lines jsonb; pid uuid; did uuid; n int; svg text; newid uuid;
  par uuid[]; ndon int;
begin
  select id into main_uid from auth.users where email = 'laia.lehmanngimenez@gmail.com';
  if main_uid is null then raise exception 'owner account not found'; end if;
  select id into o from public.organizations where name = ${q(sp.org)} and (${sp.pub ? 'true' : 'not demo_public'});
  if o is null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', main_uid, 'email', 'laia.lehmanngimenez@gmail.com', 'role', 'authenticated')::text, true);
    o := public.create_organization(${q(sp.org)}, 'Laia');
  end if;
${sp.pub ? `  insert into public.memberships (organization_id, user_id, role, email, display_name)
    values (o, main_uid, 'admin', 'laia.lehmanngimenez@gmail.com', 'Laia')
    on conflict (organization_id, user_id) do update set revoked_at = null, role = 'admin';
` : ''}  if exists (select 1 from public.memberships where organization_id = o and revoked_at is null
             and lower(email) <> all (array[${allowed}]::text[])) then
    raise exception 'This organization has a member who is not on the demo list, so nothing was changed';
  end if;
  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = ${q(sp.alias)} and revoked_at is null) then
    perform public.invite_member(o, ${q(sp.alias)}, 'admin', 'Laia');
  end if;
${(sp.also || []).map((e) => `  if not exists (select 1 from public.memberships where organization_id = o and lower(email) = ${q(e.toLowerCase())} and revoked_at is null)
     and not exists (select 1 from public.invitations where organization_id = o and lower(email) = ${q(e.toLowerCase())} and accepted_at is null) then
    perform public.invite_member(o, ${q(e.toLowerCase())}, 'admin', null);
  end if;`).join('\n')}

  -- 1. Places
  create temp table locmap (code text, id uuid, name text) on commit drop;
  for rec in select * from (values
    ${list(sp.locs, ([c, n]) => `(${q(c)}, ${q(n)})`)}) v(code, name) loop
    select id into newid from public.locations where organization_id = o and lower(name) = lower(rec.name) and archived_at is null;
    if newid is null then
      insert into public.locations (organization_id, name) values (o, rec.name) returning id into newid;
    end if;
    insert into locmap values (rec.code, newid, rec.name);
  end loop;

  -- 2. Clear what is there (the append-only guards are switched off for this and back on straight after)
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
  delete from public.location_areas where organization_id = o;
  delete from public.box_lines where organization_id = o;
  delete from public.boxes where organization_id = o;
  delete from public.items where organization_id = o;
  delete from public.programs where organization_id = o;
  -- Places left over from an earlier version of this demo are removed (nothing refers to them any more)
  delete from public.locations where organization_id = o and id not in (select id from locmap);
  update public.locations set is_collection_point = true where id in (select id from locmap);
  -- Every feature switched on, every Home card shown, every optional detail asked: a demo shows everything
  update public.org_settings set receive_fields = jsonb_build_object('donor', 'optional', 'level', 'optional', 'where', 'optional',
      'minimum', 'optional', 'expiry', 'optional', 'frozen', 'optional'),
      enabled_capabilities = array['stock', 'giveout', 'needs', 'drives', 'supporters', 'value', 'kits', 'maps'],
      home_cards = array['actions', 'attention', 'needs', 'activity'] where organization_id = o;
${sp.giveFields ? `  update public.org_settings set give_fields = ${q(JSON.stringify(sp.giveFields))}::jsonb where organization_id = o;
` : ''}
  -- 3. Programs
  create temp table progmap (name text, id uuid) on commit drop;
${progs.length ? `  for rec in select * from (values
    ${list(progs, ([n, note]) => `(${q(n)}, ${q(note)})`)}) v(name, note) loop
    insert into public.programs (organization_id, name, note) values (o, rec.name, rec.note) returning id into newid;
    insert into progmap values (rec.name, newid);
  end loop;` : ''}

  -- 4. Stock: category, item, size/type, unit, minimum, place, opening count, total received, ending count, value per unit (CAD),
  --    weight per unit (lb), when it arrives (season), which drive collects it, kind of goods, program, shelf life, frozen on arrival
  create temp table stock (cat text, name text, variant text, unit text, minimum int, loc text, opening int, rtot int, fin int,
                           price numeric, wt numeric, season text, drv text, grp text, prog text, shelf int, frz boolean) on commit drop;
  insert into stock values
    ${stockRows};

  res := public.import_items(o, (
    select jsonb_agg(jsonb_build_object('category', s.cat, 'name', s.name, 'variant', nullif(s.variant, ''), 'unit', s.unit,
                                        'minimum', s.minimum, 'location', m.name, 'quantity', s.opening, 'program', nullif(s.prog, '')))
    from stock s join locmap m on m.code = s.loc));
  if (res ->> 'ok')::boolean is not true then raise exception 'Import failed: %', res; end if;

  alter table stock add column iid uuid;
  update stock s set iid = (select i.id from public.items i
      where i.organization_id = o and lower(i.name) = lower(s.name) and coalesce(i.attributes ->> 'variant', '') = s.variant
        and i.program_id is not distinct from (select pm.id from progmap pm where pm.name = s.prog));
  if exists (select 1 from stock where iid is null) then raise exception 'An item was not created'; end if;
  update public.items i set unit_value = s.price, piece_weight = s.wt, piece_weight_unit = 'lb'
    from (select distinct iid, price, wt from stock) s where i.id = s.iid;

  -- 5. Maps: a floor plan for each place with named areas, and "where to find it" notes
  create temp table areas (loc text, name text, x numeric, y numeric, w numeric, h numeric) on commit drop;
  insert into areas values
    ${list(sp.areas, ([l, n, x, y, w, h]) => `(${q(l)}, ${q(n)}, ${x}, ${y}, ${w}, ${h})`)};
  for a in select code, id from locmap loop
    svg := '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#f5f1e6"/>'
        || '<rect x="4" y="4" width="392" height="252" fill="none" stroke="#1f3b2d" stroke-width="3"/>'
        || coalesce((select string_agg(format(
             '<rect x="%s" y="%s" width="%s" height="%s" rx="4" fill="#dfe8d8" stroke="#1f3b2d" stroke-width="1.5"/>',
             ar.x * 4, ar.y * 2.6, ar.w * 4, ar.h * 2.6), '')
           from areas ar where ar.loc = a.code), '')
        || '</svg>';
    update public.locations set map_image = 'data:image/svg+xml;charset=utf-8,'
      || replace(replace(replace(replace(replace(svg, '%', '%25'), '<', '%3C'), '>', '%3E'), '#', '%23'), '"', '%22')
      where id = a.id;
    insert into public.location_areas (organization_id, location_id, name, x, y, w, h)
      select o, a.id, ar.name, ar.x, ar.y, ar.w, ar.h from areas ar where ar.loc = a.code;
  end loop;

  create temp table wh (name text, variant text, loc text, area text) on commit drop;
  insert into wh values
    ${list(sp.where, ([n, v, l, ar]) => `(${q(n)}, ${q(v)}, ${q(l)}, ${q(ar)})`)};
  for rec in
    select s.iid as item_id, lm.id as loc_id, la.id as area_id
    from wh w
    join (select distinct name, variant, iid from stock) s on s.name = w.name and s.variant = w.variant
    join locmap lm on lm.code = w.loc
    join public.location_areas la on la.organization_id = o and la.location_id = lm.id and la.name = w.area
  loop
    perform public.post_observation(o, gen_random_uuid(), jsonb_build_array(jsonb_build_object(
      'item_id', rec.item_id, 'kind', 'where', 'location_id', rec.loc_id, 'area_id', rec.area_id)));
  end loop;

  -- 6. Donors, organizers and partners (made up), with contact details
  create temp table pmap (key text, id uuid, type text) on commit drop;
  for rec in select * from (values
    ${list(sp.parties, ([k, n, t]) => `(${q(k)}, ${q(n)}, ${q(t)})`)}) v(key, name, type) loop
    insert into public.parties (organization_id, name, type) values (o, rec.name, rec.type) returning id into newid;
    insert into pmap values (rec.key, newid, rec.type);
  end loop;
  insert into public.party_contacts (party_id, organization_id, email, phone, notes)
  select pm.id, o, v.email, v.phone, v.notes from (values
    ${list(sp.contacts, ([k, e, p, n]) => `(${q(k)}, ${q(e)}, ${q(p)}, ${q(n)})`)}) v(key, email, phone, notes)
  join pmap pm on pm.key = v.key;
  select array_agg(id order by key) into par from pmap where type in ('donor', 'organizer');
  ndon := array_length(par, 1);

  -- 7. Drives with goals, collection points, pledges and follow-ups
  create temp table dv (code text, id uuid) on commit drop;
  for rec in select * from (values
    ${list(sp.drives, (d) => `(${q(d.code)}, ${q(d.name)}, ${q(d.org)}, ${q(d.from)}, ${q(d.to)}, ${q(d.status)}, ${q(d.note)}, ${q(d.prog || '')})`)}) v(code, name, org, starts, ends, status, note, prog) loop
    insert into public.drives (organization_id, name, organizer_id, starts_on, ends_on, status, note, program_id)
    values (o, rec.name, (select id from pmap where key = rec.org), rec.starts::date, rec.ends::date, rec.status, rec.note,
            (select id from progmap where name = rec.prog)) returning id into newid;
    insert into dv values (rec.code, newid);
  end loop;
  insert into public.drive_locations (drive_id, location_id, organization_id)
  select dv.id, lm.id, o from (values
    ${list(sp.drives.flatMap((d) => d.locs.map((l) => [d.code, l])), ([d, l]) => `(${q(d)}, ${q(l)})`)}) v(d, l)
  join dv on dv.code = v.d join locmap lm on lm.code = v.l;
  insert into public.drive_targets (organization_id, drive_id, item_id, quantity, unit)
  select o, dv.id, s.iid, v.q, s.unit from (values
    ${list(sp.targets, ([d, n, v, qty]) => `(${q(d)}, ${q(n)}, ${q(v || '')}, ${qty})`)}) v(d, n, var, q)
  join dv on dv.code = v.d
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;
${sp.catTargets && sp.catTargets.length ? `  insert into public.drive_targets (organization_id, drive_id, category_id, quantity, unit)
  select o, dv.id, c.id, v.q, v.u from (values
    ${list(sp.catTargets, ([d, c, qty, u]) => `(${q(d)}, ${q(c)}, ${qty}, ${q(u)})`)}) v(d, n, q, u)
  join dv on dv.code = v.d join public.categories c on c.organization_id = o and c.name = v.n;` : ''}

  create temp table plmap (key text, id uuid, party uuid, drive uuid, note text) on commit drop;
  for rec in select * from (values
    ${list(sp.pledges, ([k, d, p, desc, qty, u, exp]) => `(${q(k)}, ${q(d)}, ${q(p)}, ${q(desc)}, ${qty == null ? 'null::int' : qty}, ${q(u)}, ${q(exp)})`)}) v(key, d, p, descr, qty, unit, expected) loop
    insert into public.pledges (organization_id, drive_id, party_id, description, quantity, unit, expected_on)
    values (o, (select id from dv where code = rec.d), (select id from pmap where key = rec.p), rec.descr, rec.qty, rec.unit, rec.expected::date)
    returning id into newid;
    insert into plmap values (rec.key, newid, (select id from pmap where key = rec.p), (select id from dv where code = rec.d), rec.descr);
  end loop;

  insert into public.follow_ups (organization_id, party_id, drive_id, due_on, body, status, done_at)
  select o, (select id from pmap where key = v.p), (select id from dv where code = v.d), v.due::date, v.body, v.st, v.done::timestamptz
  from (values
    ${list(sp.followups, ([p, d, due, body, st, done]) => `(${q(p)}, ${q(d)}, ${q(due)}, ${q(body)}, ${q(st)}, ${q(done)})`)}) v(p, d, due, body, st, done);

  -- 8. Needs: what the team is asking for right now
  insert into public.needs (organization_id, item_id, urgency, quantity, unit, shareable, status, note, resolved_at)
  select o, s.iid, v.urg, v.q, s.unit, v.sh, v.st, v.note, case when v.st = 'resolved' then timestamptz '${addDays(start, 17)} 12:00' end
  from (values
    ${list(sp.needs, ([n, v, urg, qty, sh, st, note]) => `(${q(n)}, ${q(v || '')}, ${q(urg)}, ${qty}, ${sh}, ${q(st)}, ${q(note)})`)}) v(n, var, urg, q, sh, st, note)
  join (select distinct name, variant, iid, unit from stock) s on s.name = v.n and s.variant = v.var;

  -- 9. Thirteen weeks of history from ${start}: pledged deliveries first, then the weekly drop-offs and give-outs
  create temp table pq (pkey text, name text, variant text, loc text, qty int, w int) on commit drop;
  ${sp.deliveries.length ? `insert into pq values
    ${list(sp.deliveries, ([k, n, v, l, qty, w]) => `(${q(k)}, ${q(n)}, ${q(v || '')}, ${q(l)}, ${qty}, ${w})`)};` : ''}
  create temp table dw (code text, a int, b int) on commit drop;
  insert into dw values ${list(Object.entries(sp.windows), ([c, [a, b]]) => `(${q(c)}, ${a}, ${b})`)};
  create temp table gn (grp text, recv text, give text) on commit drop;
  insert into gn values ${list(sp.groups, ([g, r, v]) => `(${q(g)}, ${q(r)}, ${q(v)})`)};

  perform setseed(${sp.seed});
  -- What makes the charts interesting: whole kinds of goods have big and quiet weeks together (group factors), the whole
  -- organization has a trend with a holiday dip and a pre-holiday surge (week factors), and single items arrive in lumps.
  create temp table gw (grp text, w int, fi numeric, fo numeric) on commit drop;
  insert into gw select g.grp, gs.w, 0.25 + random() * 1.9, 0.45 + random() * 1.3
    from (select distinct grp from stock) g cross join generate_series(0, 12) as gs(w);
  create temp table gl (w int, fi numeric, fo numeric) on commit drop;
  insert into gl select gs.w,
      (0.75 + 0.035 * gs.w) * (0.7 + random() * 0.6) * case gs.w when 7 then 0.55 when 2 then 0.7 when 11 then 1.4 when 12 then 1.2 else 1 end,
      (0.85 + 0.025 * gs.w) * (0.75 + random() * 0.5) * case gs.w when 7 then 0.75 when 10 then 1.3 when 11 then 1.35 else 1 end
    from generate_series(0, 12) as gs(w);
  create temp table wk on commit drop as
  with base as (
    select s.iid as item_id, lm.id as loc_id, s.name, s.variant, s.cat, s.price, s.opening, s.fin, s.rtot, s.shelf, s.frz, s.grp,
           coalesce(p.qty, 0) as pq, p.w as pw, p.pkey, gs.w, floor(random() * 3)::int as bk,
           case when dw.code is not null and gs.w between dw.a and dw.b then s.drv else 'none' end as eff,
           (case when random() < 0.3 then 0.05 else 0.3 + random() * 2.0 end) * gw.fi * gl.fi * ${SEASONS('win')} as win,
           (case when random() < 0.12 then 0.1 else 0.5 + random() * 1.1 end) * gw.fo * gl.fo * ${SEASONS('out')} as wout
    from stock s
    join locmap lm on lm.code = s.loc
    left join pq p on p.name = s.name and p.variant = s.variant and p.loc = s.loc
    left join dw on dw.code = s.drv
    cross join generate_series(0, 12) as gs(w)
    join gw on gw.grp = s.grp and gw.w = gs.w
    join gl on gl.w = gs.w
  ), step as (
    select b.*, round((b.rtot - b.pq) * b.win / sum(b.win) over (partition by b.item_id, b.loc_id))::int as rq from base b
  )
  select item_id, loc_id, name, variant, cat, price, opening, fin, shelf, frz, grp, pq, pw, pkey, w, bk, eff, rq, wout,
         (opening + sum(rq) over (partition by item_id, loc_id) + pq - fin) as gtot, 0 as ge
  from step;
  alter table wk add column gq int;
  update wk x set gq = round(x.gtot * x.wout / t.sw)::int
    from (select item_id, loc_id, sum(wout) as sw from wk group by item_id, loc_id) t
    where t.item_id = x.item_id and t.loc_id = x.loc_id;
  if exists (select 1 from wk where gtot < 0) then raise exception 'A stock line would have to end above what it can reach'; end if;

  create temp table run (item_id uuid, loc_id uuid, open0 int, g int, cr int, cg int, primary key (item_id, loc_id)) on commit drop;
  insert into run select distinct item_id, loc_id, opening, gtot, 0, 0 from wk;
  create temp table tx (id uuid primary key, ts timestamptz) on commit drop;

  for wn in 0..12 loop
    update run set cr = run.cr + x.rq + case when x.pw = wn then x.pq else 0 end
      from wk x where x.item_id = run.item_id and x.loc_id = run.loc_id and x.w = wn;
    update wk set ge = case when wk.w = 12 then greatest(r.g - r.cg, 0)
                            else greatest(least(wk.gq, r.g - r.cg, r.open0 + r.cr - r.cg), 0) end
      from run r where r.item_id = wk.item_id and r.loc_id = wk.loc_id and wk.w = wn;
    update run set cg = run.cg + x.ge from wk x where x.item_id = run.item_id and x.loc_id = run.loc_id and x.w = wn;

    -- pledged deliveries this week
    for rec in select w2.pkey, w2.pq as qty, w2.item_id, w2.loc_id, w2.price, w2.shelf, w2.frz from wk w2
               where w2.w = wn and w2.pw = wn and w2.pq > 0 loop
      tid := (public.post_receive(o, gen_random_uuid(),
        jsonb_build_array(jsonb_build_object('item_id', rec.item_id, 'quantity', rec.qty, 'location_id', rec.loc_id,
          'expires_on', case when rec.shelf > 0 then (date '${start}' + 7 * wn + rec.shelf)::text end,
          'frozen_on', case when rec.frz then (date '${start}' + 7 * wn)::text end,
          'value', jsonb_build_object('status', 'estimated', 'amount', round(rec.qty * rec.price, 2), 'currency', 'CAD',
                                      'method', 'staff_estimate'))),
        party => (select party from plmap where key = rec.pkey), note => (select note from plmap where key = rec.pkey),
        drive => (select drive from plmap where key = rec.pkey), pledge => (select id from plmap where key = rec.pkey),
        complete_pledge => true) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '${start}' + 7 * wn + time '14:00' + random() * interval '2 hours');
    end loop;

    -- weekly drop-offs, one receipt per drive and kind of goods
    -- (up to three receipts per kind of goods, on different days: mostly Tuesday, Thursday and Saturday)
    gi := 0;
    for gr in select distinct eff, wk.grp as g, bk from wk where w = wn and rq > 0 order by eff, g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 1, 1, 2, 3, 3, 3, 4, 5, 5, 6])[1 + floor(random() * 11)::int];
      if wn = 12 then dayoff := least(dayoff, ${lastDay}); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', rq, 'location_id', loc_id,
               'expires_on', case when shelf > 0 then (date '${start}' + 7 * wn + dayoff + shelf)::text end,
               'frozen_on', case when frz then (date '${start}' + 7 * wn + dayoff)::text end,
               'value', jsonb_build_object('status', 'estimated', 'amount', round(rq * price * (0.8 + random() * 0.4)::numeric, 2),
                                           'currency', 'CAD', 'method', 'staff_estimate')))
        into lines from wk where w = wn and rq > 0 and eff = gr.eff and wk.grp = gr.g and wk.bk = gr.bk;
      did := (select id from dv where code = gr.eff);
      pid := par[1 + floor(power(random(), 1.7) * ndon)::int];
      tid := (public.post_receive(o, gen_random_uuid(), lines, party => pid,
                note => coalesce((select recv from gn where gn.grp = gr.g), 'Weekly drop-off'), drive => did)
              ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '${start}' + 7 * wn + dayoff + time '09:00' + random() * interval '8 hours');
    end loop;

    -- weekly give-outs, one record per kind of goods
    -- (give-outs happen on different days too: busiest Thursday to Saturday)
    gi := 0;
    for gr in select distinct wk.grp as g, bk from wk where w = wn and ge > 0 order by g, bk loop
      gi := gi + 1;
      dayoff := (array[1, 2, 3, 3, 3, 4, 4, 5, 5, 5, 6, 0])[1 + floor(random() * 12)::int];
      if wn = 12 then dayoff := least(dayoff, ${lastDay}); end if;
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', ge, 'location_id', loc_id))
        into lines from wk where w = wn and ge > 0 and wk.grp = gr.g and wk.bk = gr.bk;
      tid := (public.post_give(o, gen_random_uuid(), lines,
                note => coalesce((select give from gn where gn.grp = gr.g), 'Weekly give-out')) ->> 'transaction_id')::uuid;
      insert into tx values (tid, date '${start}' + 7 * wn + dayoff + time '10:00' + random() * interval '8 hours');
    end loop;
  end loop;

  for rec in select id from public.transactions where organization_id = o and kind = 'count' loop
    insert into tx values (rec.id, timestamptz '${addDays(start, -7)} 10:00' + random() * interval '3 hours');
  end loop;

  -- Give the history its real dates (guards off only for this)
  alter table public.movements disable trigger movements_append_only;
  alter table public.observations disable trigger observations_append_only;
  alter table public.transactions disable trigger transactions_append_only;
  update public.transactions t set occurred_at = x.ts, created_at = x.ts from tx x where t.id = x.id;
  -- Different people hand things out, so the give-out log has someone to show
  update public.transactions t set helper_name = (array['Maria L.', 'Dev P.', 'Sam K.', 'Priya N.', 'Jordan T.'])[1 + abs(hashtext(t.id::text)) % 5]
   where t.organization_id = o and t.kind = 'give';
  update public.movements m set created_at = x.ts
    from public.transaction_lines l join tx x on x.id = l.transaction_id where m.transaction_line_id = l.id;
  update public.observations set observed_at = timestamptz '${addDays(start, -7)} 11:00' + random() * interval '3 hours' where organization_id = o;
  alter table public.movements enable trigger movements_append_only;
  alter table public.observations enable trigger observations_append_only;
  alter table public.transactions enable trigger transactions_append_only;

  -- Every line must end exactly where the stock list says
  select count(*) into n
  from stock s join locmap lm on lm.code = s.loc
  where coalesce((select sum(m.quantity_delta) from public.movements m where m.item_id = s.iid and m.location_id = lm.id), 0) <> s.fin;
  if n <> 0 then raise exception 'Stock does not end where it should for % lines, so nothing was changed', n; end if;
${boxes.length ? `
  -- 10. Long-term stock (frozen or long-dated food) and ready-made boxes and bags
  update public.items i set stock_kind = 'longterm'
   where i.organization_id = o and exists (select 1 from public.transaction_lines l join public.transactions t on t.id = l.transaction_id
           where l.item_id = i.id and (l.frozen_on is not null or l.expires_on - t.created_at::date >= 150));
  insert into public.boxes (organization_id, name)
  select o, v.name from (values ${list(boxes, ([n]) => `(${q(n)})`)}) v(name);
  insert into public.box_lines (box_id, organization_id, item_id, quantity)
  select b.id, o, s.iid, v.q from (values
    ${list(boxLines, ([b, n, v, qty]) => `(${q(b)}, ${q(n)}, ${q(v)}, ${qty})`)}) v(box, n, var, q)
  join public.boxes b on b.organization_id = o and b.name = v.box
  join (select distinct name, variant, iid from stock) s on s.name = v.n and s.variant = v.var;
` : ''}${sp.pub ? `  update public.memberships set revoked_at = now() where organization_id = o and user_id = main_uid;
  update public.organizations set demo_public = true where id = o;
` : ''}end $$;
`;
}

module.exports = { build, S };

if (require.main === module) {
  const dir = path.join(__dirname, 'specs');
  const only = process.argv[2];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const name = f.replace(/\.js$/, '');
    if (only && only !== name) continue;
    const sp = require(path.join(dir, f));
    const out = path.join(__dirname, '..', `demo-${name}.sql`);
    fs.writeFileSync(out, build(sp));
    console.log('wrote', out, sp.stock.length, 'stock lines');
  }
}

