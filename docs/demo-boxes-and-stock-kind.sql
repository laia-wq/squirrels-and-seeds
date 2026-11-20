-- DEMO ONLY. After migration 20261120000025: marks frozen and shelf-stable items as long-term stock in the demo organizations,
-- and adds a few ready-made boxes and bags to each. Safe to run again (it replaces the boxes of these organizations).
do $$
declare n int;
begin
  update public.items i set stock_kind = 'longterm'
  where i.organization_id in (select id from public.organizations where name in (
        'Habitat ReStore (demo)', 'oneROOF Youth Services', 'Guelph-Wellington Women in Crisis (demo)',
        'Mount Forest Community Pantry (demo)', 'KinBridge', 'Food4Kids Waterloo Region (demo)'))
    and exists (select 1 from public.transaction_lines l join public.transactions t on t.id = l.transaction_id
                where l.item_id = i.id and (l.frozen_on is not null or l.expires_on - t.created_at::date >= 150));

  create temp table bx (org text, box text, item text, variant text, qty numeric) on commit drop;
  insert into bx values
    ('Habitat ReStore (demo)', 'Homeowner welcome kit', 'Towels', '', 2), ('Habitat ReStore (demo)', 'Homeowner welcome kit', 'Hygiene welcome kits', '', 1),
    ('Habitat ReStore (demo)', 'Homeowner welcome kit', 'Starter kitchen sets', '', 1), ('Habitat ReStore (demo)', 'Homeowner welcome kit', 'Canned soup', '', 4),
    ('Habitat ReStore (demo)', 'Homeowner welcome kit', 'Pasta', '', 2), ('Habitat ReStore (demo)', 'Homeowner welcome kit', 'Work gloves', '', 1),
    ('Habitat ReStore (demo)', 'Build day lunch pack', 'Build day lunches', '', 10), ('Habitat ReStore (demo)', 'Build day lunch pack', 'Bread', '', 2),
    ('oneROOF Youth Services', 'Hygiene pack', 'Body wash', '', 1), ('oneROOF Youth Services', 'Hygiene pack', 'Toothpaste', '', 1),
    ('oneROOF Youth Services', 'Hygiene pack', 'Toothbrushes', '', 1), ('oneROOF Youth Services', 'Hygiene pack', 'Razors', '', 1),
    ('oneROOF Youth Services', 'Hygiene pack', 'Underwear', '', 3), ('oneROOF Youth Services', 'Hygiene pack', 'Socks', '', 2),
    ('oneROOF Youth Services', 'Food hamper', 'Canned soup', '', 4), ('oneROOF Youth Services', 'Food hamper', 'Pasta', '', 2),
    ('oneROOF Youth Services', 'Food hamper', 'Canned tuna', '', 2), ('oneROOF Youth Services', 'Food hamper', 'Cereal', '', 1),
    ('oneROOF Youth Services', 'Food hamper', 'Peanut butter', '', 1), ('oneROOF Youth Services', 'Food hamper', 'Rice', '', 1),
    ('oneROOF Youth Services', 'Move-in kit', 'Bedding sets', '', 1), ('oneROOF Youth Services', 'Move-in kit', 'Towels', '', 2),
    ('oneROOF Youth Services', 'Move-in kit', 'Dishware sets', '', 1), ('oneROOF Youth Services', 'Move-in kit', 'Cleaning supplies', '', 1),
    ('Guelph-Wellington Women in Crisis (demo)', 'Arrival bag', 'Pajamas', '', 2), ('Guelph-Wellington Women in Crisis (demo)', 'Arrival bag', 'Shampoo and conditioner', '', 1),
    ('Guelph-Wellington Women in Crisis (demo)', 'Arrival bag', 'Soap and body wash', '', 1), ('Guelph-Wellington Women in Crisis (demo)', 'Arrival bag', 'Toothpaste and toothbrushes', '', 1),
    ('Guelph-Wellington Women in Crisis (demo)', 'Arrival bag', 'Towels', '', 2), ('Guelph-Wellington Women in Crisis (demo)', 'Arrival bag', 'Tops and pants', '', 3),
    ('Guelph-Wellington Women in Crisis (demo)', 'Pantry hamper', 'Canned soup', '', 4), ('Guelph-Wellington Women in Crisis (demo)', 'Pantry hamper', 'Pasta', '', 2),
    ('Guelph-Wellington Women in Crisis (demo)', 'Pantry hamper', 'Cereal', '', 1), ('Guelph-Wellington Women in Crisis (demo)', 'Pantry hamper', 'Peanut butter', '', 1),
    ('Guelph-Wellington Women in Crisis (demo)', 'Pantry hamper', 'Rice', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Canned soup', '', 3), ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Canned vegetables', '', 3),
    ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Pasta', '', 2), ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Pasta sauce', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Cereal', '', 1), ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Peanut butter', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Eggs', '', 1), ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Milk', '', 2),
    ('Mount Forest Community Pantry (demo)', 'Weekly hamper', 'Bread', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Seniors meal bag', 'Frozen dinners', '', 5), ('Mount Forest Community Pantry (demo)', 'Seniors meal bag', 'Church casserole', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Seniors meal bag', 'Soup for seniors', '', 2), ('Mount Forest Community Pantry (demo)', 'Seniors meal bag', 'Oatmeal packets', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Seniors meal bag', 'Meal delivery bags', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Baby bag', 'Diapers', 'Size 4', 1), ('Mount Forest Community Pantry (demo)', 'Baby bag', 'Baby wipes', '', 1),
    ('Mount Forest Community Pantry (demo)', 'Baby bag', 'Formula', 'Infant', 1),
    ('KinBridge', 'Family food hamper', 'Canned soup', '', 4), ('KinBridge', 'Family food hamper', 'Canned vegetables', '', 3),
    ('KinBridge', 'Family food hamper', 'Pasta', '', 2), ('KinBridge', 'Family food hamper', 'Rice', '', 1),
    ('KinBridge', 'Family food hamper', 'Peanut butter', '', 1), ('KinBridge', 'Family food hamper', 'Cereal', '', 1),
    ('KinBridge', 'Baby essentials', 'Diapers', 'Size 3', 1), ('KinBridge', 'Baby essentials', 'Baby wipes', '', 2), ('KinBridge', 'Baby essentials', 'Formula', 'Infant', 1),
    ('KinBridge', 'Winter warmth pack', 'Hats and mitts', '', 2), ('KinBridge', 'Winter warmth pack', 'Socks', '', 2), ('KinBridge', 'Winter warmth pack', 'Winter coats', 'Adult', 1),
    ('Food4Kids Waterloo Region (demo)', 'Weekend meal bag', 'Macaroni and cheese', '', 2), ('Food4Kids Waterloo Region (demo)', 'Weekend meal bag', 'Canned beans', '', 2),
    ('Food4Kids Waterloo Region (demo)', 'Weekend meal bag', 'Granola bars', '', 1), ('Food4Kids Waterloo Region (demo)', 'Weekend meal bag', 'Fruit cups', '', 2),
    ('Food4Kids Waterloo Region (demo)', 'Weekend meal bag', 'Shelf-stable milk', '', 1), ('Food4Kids Waterloo Region (demo)', 'Weekend meal bag', 'Cereal', '', 1);

  insert into bx values
    ('Hope House Guelph (demo)', 'Food Market hamper', 'Canned soup', '', 3), ('Hope House Guelph (demo)', 'Food Market hamper', 'Canned vegetables', '', 3),
    ('Hope House Guelph (demo)', 'Food Market hamper', 'Pasta', '', 2), ('Hope House Guelph (demo)', 'Food Market hamper', 'Pasta sauce', '', 1),
    ('Hope House Guelph (demo)', 'Food Market hamper', 'Cereal', '', 1), ('Hope House Guelph (demo)', 'Food Market hamper', 'Peanut butter', '', 1),
    ('Hope House Guelph (demo)', 'Food Market hamper', 'Eggs', '', 1), ('Hope House Guelph (demo)', 'Food Market hamper', 'Bread', '', 1),
    ('Hope House Guelph (demo)', 'Baby bag', 'Diapers', 'Size 3', 1), ('Hope House Guelph (demo)', 'Baby bag', 'Baby wipes', '', 1), ('Hope House Guelph (demo)', 'Baby bag', 'Formula', 'Infant', 1),
    ('Food Bank of Waterloo Region (demo)', 'Family hamper', 'Canned vegetables', '', 4), ('Food Bank of Waterloo Region (demo)', 'Family hamper', 'Canned soup', '', 3),
    ('Food Bank of Waterloo Region (demo)', 'Family hamper', 'Pasta', '', 3), ('Food Bank of Waterloo Region (demo)', 'Family hamper', 'Rice', '', 5),
    ('Food Bank of Waterloo Region (demo)', 'Family hamper', 'Peanut butter', '', 1), ('Food Bank of Waterloo Region (demo)', 'Family hamper', 'Cereal', '', 1),
    ('Food Bank of Waterloo Region (demo)', 'Baby pack', 'Diapers', 'Size 4', 1), ('Food Bank of Waterloo Region (demo)', 'Baby pack', 'Baby wipes', '', 1),
    ('Food Bank of Waterloo Region (demo)', 'Baby pack', 'Formula', 'Infant', 1),
    ('Marillac Place (demo)', 'Welcome pack', 'Shampoo', '', 1), ('Marillac Place (demo)', 'Welcome pack', 'Conditioner', '', 1), ('Marillac Place (demo)', 'Welcome pack', 'Body wash', '', 1),
    ('Marillac Place (demo)', 'Welcome pack', 'Toothpaste', '', 1), ('Marillac Place (demo)', 'Welcome pack', 'Toothbrushes', '', 1), ('Marillac Place (demo)', 'Welcome pack', 'Deodorant', '', 1),
    ('Marillac Place (demo)', 'Welcome pack', 'Towels', '', 1), ('Marillac Place (demo)', 'Welcome pack', 'Pajamas', '', 2),
    ('Marillac Place (demo)', 'Baby pack', 'Pampers', 'Size 3', 1), ('Marillac Place (demo)', 'Baby pack', 'Baby wipes', '', 1), ('Marillac Place (demo)', 'Baby pack', 'Similac', 'Infant', 1),
    ('Reception House (demo)', 'Arrival kit', 'Welcome kits', '', 1), ('Reception House (demo)', 'Arrival kit', 'Welcome hygiene bags', '', 1),
    ('Reception House (demo)', 'Arrival kit', 'First-day grocery bags', '', 1), ('Reception House (demo)', 'Arrival kit', 'Towels', '', 2), ('Reception House (demo)', 'Arrival kit', 'Bedding sets', '', 1),
    ('Reception House (demo)', 'Kitchen set', 'Dishes and cutlery', '', 1), ('Reception House (demo)', 'Kitchen set', 'Pots and pans', '', 1), ('Reception House (demo)', 'Kitchen set', 'Kettles and small appliances', '', 1);

  update public.items i set stock_kind = 'longterm'
  where i.organization_id in (select id from public.organizations where name in (
        'Hope House Guelph (demo)', 'Food Bank of Waterloo Region (demo)', 'Marillac Place (demo)', 'Reception House (demo)'))
    and exists (select 1 from public.transaction_lines l join public.transactions t on t.id = l.transaction_id
                where l.item_id = i.id and (l.frozen_on is not null or l.expires_on - t.created_at::date >= 150));

  delete from public.boxes where organization_id in (select id from public.organizations where name in (select org from bx));
  insert into public.boxes (organization_id, name)
    select o.id, b.box from (select distinct org, box from bx) b join public.organizations o on o.name = b.org;
  insert into public.box_lines (box_id, organization_id, item_id, quantity)
    select bo.id, bo.organization_id, i.id, x.qty
    from bx x
    join public.organizations o on o.name = x.org
    join public.boxes bo on bo.organization_id = o.id and bo.name = x.box and bo.archived_at is null
    join public.items i on i.organization_id = o.id and i.archived_at is null and lower(i.name) = lower(x.item)
                       and coalesce(i.attributes ->> 'variant', '') = x.variant;
  select count(*) into n from public.box_lines where organization_id in (select id from public.organizations where name in (select org from bx));
  if n < 70 then raise exception 'Only % box lines were created, so nothing was changed', n; end if;
end $$;
