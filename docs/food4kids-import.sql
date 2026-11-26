-- Food4Kids Waterloo Region: replaces the made-up example data with Emily's standardized food value list
-- (2027 Food4Kids Standardized Food Valued.xlsx, sent 2026-11-26). One item per category and size, each with its
-- standard dollar value per unit (CAD). Sizes with no value (N/A) are left out.
--
-- !! ONE-TIME SCRIPT. It deletes every item, donation, donor and drive in the organization, and the ledger cannot be
-- !! recovered. Do not run it again once the team has recorded real donations.
--
-- Keeps: the organization, its settings, the team and open invitations, and the places (with their map areas).
-- Everything runs as one statement, so if anything goes wrong nothing is changed.
do $$
declare
  o uuid;
  uid uuid;
  uemail text;
  res jsonb;
  n_items int;
  n_priced int;
begin
  select id into o from public.organizations where name in ('Food4Kids Waterloo Region', 'Food4Kids Waterloo Region (demo)') and not demo_public;
  if o is null then raise exception 'organization not found'; end if;

  select user_id, email into uid, uemail from public.memberships
    where organization_id = o and role = 'admin' and revoked_at is null and not read_only order by created_at limit 1;
  if uid is null then raise exception 'no admin to act as'; end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'email', uemail, 'role', 'authenticated')::text, true);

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
  delete from public.box_lines where organization_id = o;
  delete from public.boxes where organization_id = o;
  delete from public.items where organization_id = o;
  delete from public.categories where organization_id = o;

  create temp table f4k (cat text, name text, variant text, unit text, price numeric) on commit drop;
  insert into f4k values
    (E'Canned Pasta / Pasta Meals', E'Canned Pasta / Pasta Meals', E'Medium (301\u2013500 mL)', E'cans', 1.5),
    (E'Canned Pasta / Pasta Meals', E'Canned Pasta / Pasta Meals', E'Large (501+ mL)', E'cans', 6.0),
    (E'Canned Fruit', E'Canned Fruit', E'Small (200\u2013300 mL)', E'cans', 1.25),
    (E'Canned Fruit', E'Canned Fruit', E'Medium (301\u2013500 mL)', E'cans', 2.0),
    (E'Canned Fruit', E'Canned Fruit', E'Large (501+ mL)', E'cans', 3.0),
    (E'Canned Vegetables', E'Canned Vegetables', E'Small (200\u2013300 mL)', E'cans', 1.25),
    (E'Canned Vegetables', E'Canned Vegetables', E'Medium (301\u2013500 mL)', E'cans', 1.5),
    (E'Canned Vegetables', E'Canned Vegetables', E'Large (501+ mL)', E'cans', 2.5),
    (E'Canned Beans / Legumes', E'Canned Beans / Legumes', E'Small (200\u2013300 mL)', E'cans', 1.25),
    (E'Canned Beans / Legumes', E'Canned Beans / Legumes', E'Medium (301\u2013500 mL)', E'cans', 1.5),
    (E'Canned Beans / Legumes', E'Canned Beans / Legumes', E'Large (501+ mL)', E'cans', 1.75),
    (E'Canned Meat / Protein', E'Canned Meat / Protein', E'Small (100\u2013150 g)', E'cans', 1.25),
    (E'Canned Meat / Protein', E'Canned Meat / Protein', E'Medium (151\u2013250 g)', E'cans', 2.25),
    (E'Canned Meat / Protein', E'Canned Meat / Protein', E'Large (251+ g)', E'cans', 3.75),
    (E'Canned Soup', E'Canned Soup', E'Small (200\u2013300 mL)', E'cans', 1.0),
    (E'Canned Soup', E'Canned Soup', E'Medium (301\u2013500 mL)', E'cans', 2.0),
    (E'Canned Soup', E'Canned Soup', E'Large (501+ mL)', E'cans', 3.0),
    (E'Pasta \u2013 Dry', E'Pasta \u2013 Dry', E'Small (200\u2013400 g)', E'packages', 1.5),
    (E'Pasta \u2013 Dry', E'Pasta \u2013 Dry', E'Medium (401\u2013700 g)', E'packages', 2.0),
    (E'Pasta \u2013 Dry', E'Pasta \u2013 Dry', E'Large (701+ g)', E'packages', 2.5),
    (E'Pasta Sauce', E'Pasta Sauce', E'Small (200\u2013400 mL)', E'containers', 2.0),
    (E'Pasta Sauce', E'Pasta Sauce', E'Medium (401\u2013700 mL)', E'containers', 2.5),
    (E'Pasta Sauce', E'Pasta Sauce', E'Large (701+ mL)', E'containers', 3.0),
    (E'Boxed Mac & Cheese', E'Boxed Mac & Cheese', E'Small (150\u2013200 g)', E'boxes', 1.0),
    (E'Boxed Mac & Cheese', E'Boxed Mac & Cheese', E'Medium (201\u2013250 g)', E'boxes', 1.25),
    (E'Boxed Mac & Cheese', E'Boxed Mac & Cheese', E'Large (251+ g)', E'boxes', 2.0),
    (E'Side Dishes \u2013 Rice', E'Side Dishes \u2013 Rice', E'Small (100\u2013150 g)', E'packages', 1.5),
    (E'Side Dishes \u2013 Rice', E'Side Dishes \u2013 Rice', E'Medium (151\u2013250 g)', E'packages', 2.0),
    (E'Side Dishes \u2013 Rice', E'Side Dishes \u2013 Rice', E'Large (251+ g)', E'packages', 2.5),
    (E'Side Dishes \u2013 Pasta', E'Side Dishes \u2013 Pasta', E'Small (100\u2013150 g)', E'packages', 1.5),
    (E'Side Dishes \u2013 Pasta', E'Side Dishes \u2013 Pasta', E'Medium (151\u2013250 g)', E'packages', 2.0),
    (E'Side Dishes \u2013 Pasta', E'Side Dishes \u2013 Pasta', E'Large (251+ g)', E'packages', 2.5),
    (E'Rice \u2013 Plain', E'Rice \u2013 Plain', E'Small (250\u2013500 g)', E'packages', 1.5),
    (E'Rice \u2013 Plain', E'Rice \u2013 Plain', E'Medium (501 g\u20131 kg)', E'packages', 2.5),
    (E'Rice \u2013 Plain', E'Rice \u2013 Plain', E'Large (1+ kg)', E'packages', 4.0),
    (E'Cereal \u2013 Breakfast', E'Cereal \u2013 Breakfast', E'Small (200\u2013350 g)', E'boxes', 3.0),
    (E'Cereal \u2013 Breakfast', E'Cereal \u2013 Breakfast', E'Medium (351\u2013600 g)', E'boxes', 4.0),
    (E'Cereal \u2013 Breakfast', E'Cereal \u2013 Breakfast', E'Large (601+ g)', E'boxes', 6.0),
    (E'Granola Bars / Cereal Bars', E'Granola Bars / Cereal Bars', E'Small (1\u20136 bars)', E'packages', 2.5),
    (E'Granola Bars / Cereal Bars', E'Granola Bars / Cereal Bars', E'Medium (7\u201312 bars)', E'packages', 5.0),
    (E'Granola Bars / Cereal Bars', E'Granola Bars / Cereal Bars', E'Large (13+ bars)', E'packages', 7.0),
    (E'Fruit Snacks', E'Fruit Snacks', E'Small (1\u20136 pouches)', E'packages', 2.5),
    (E'Fruit Snacks', E'Fruit Snacks', E'Medium (7\u201312 pouches)', E'packages', 5.0),
    (E'Fruit Snacks', E'Fruit Snacks', E'Large (13+ pouches)', E'packages', 7.0),
    (E'Crackers', E'Crackers', E'Small (150\u2013250 g)', E'packages', 2.0),
    (E'Crackers', E'Crackers', E'Medium (251\u2013400 g)', E'packages', 3.0),
    (E'Crackers', E'Crackers', E'Large (401+ g)', E'packages', 4.5),
    (E'Cookies', E'Cookies', E'Small (150\u2013250 g)', E'packages', 2.0),
    (E'Cookies', E'Cookies', E'Medium (251\u2013400 g)', E'packages', 3.0),
    (E'Cookies', E'Cookies', E'Large (401+ g)', E'packages', 4.5),
    (E'Snack Foods', E'Snack Foods', E'Small (100\u2013250 g)', E'packages', 2.0),
    (E'Snack Foods', E'Snack Foods', E'Medium (251\u2013500 g)', E'packages', 3.5),
    (E'Snack Foods', E'Snack Foods', E'Large (501+ g)', E'packages', 5.0),
    (E'Peanut Butter / Nut Butter', E'Peanut Butter / Nut Butter', E'Small (250\u2013500 g)', E'containers', 3.0),
    (E'Peanut Butter / Nut Butter', E'Peanut Butter / Nut Butter', E'Medium (501\u2013750 g)', E'containers', 4.0),
    (E'Peanut Butter / Nut Butter', E'Peanut Butter / Nut Butter', E'Large (751+ g)', E'containers', 6.0),
    (E'Jam / Spreads', E'Jam / Spreads', E'Small (250\u2013400 mL)', E'containers', 3.0),
    (E'Jam / Spreads', E'Jam / Spreads', E'Medium (401\u2013600 mL)', E'containers', 4.0),
    (E'Jam / Spreads', E'Jam / Spreads', E'Large (601+ mL)', E'containers', 5.5),
    (E'Applesauce', E'Applesauce', E'Small (1\u20134 units)', E'packages', 2.0),
    (E'Applesauce', E'Applesauce', E'Medium (5\u201312 units)', E'packages', 4.0),
    (E'Applesauce', E'Applesauce', E'Large (13+ units)', E'packages', null),
    (E'Pudding / Shelf-Stable Desserts', E'Pudding / Shelf-Stable Desserts', E'Small (1\u20134 units)', E'packages', 2.0),
    (E'Pudding / Shelf-Stable Desserts', E'Pudding / Shelf-Stable Desserts', E'Medium (5\u201312 units)', E'packages', 4.0),
    (E'Pudding / Shelf-Stable Desserts', E'Pudding / Shelf-Stable Desserts', E'Large (13+ units)', E'packages', 6.0),
    (E'Instant Oatmeal', E'Instant Oatmeal', E'Small (1\u20135 packets/cups)', E'packages', 2.0),
    (E'Instant Oatmeal', E'Instant Oatmeal', E'Medium (6\u201310 packets/cups)', E'packages', 3.5),
    (E'Instant Oatmeal', E'Instant Oatmeal', E'Large (11+ packets/cups)', E'packages', 5.0),
    (E'Quick Oats / Rolled Oats', E'Quick Oats / Rolled Oats', E'Small (250\u2013500 g)', E'packages', 2.0),
    (E'Quick Oats / Rolled Oats', E'Quick Oats / Rolled Oats', E'Medium (501 g\u20131 kg)', E'packages', 3.5),
    (E'Quick Oats / Rolled Oats', E'Quick Oats / Rolled Oats', E'Large (1+ kg)', E'packages', 5.0),
    (E'Pancake / Baking Mixes', E'Pancake / Baking Mixes', E'Small (250\u2013500 g)', E'packages', 2.0),
    (E'Pancake / Baking Mixes', E'Pancake / Baking Mixes', E'Medium (501 g\u20131 kg)', E'packages', 3.5),
    (E'Pancake / Baking Mixes', E'Pancake / Baking Mixes', E'Large (1+ kg)', E'packages', 5.0),
    (E'Shelf-Stable Milk', E'Shelf-Stable Milk', E'200 mL', E'boxes', 0.8),
    (E'Shelf-Stable Milk', E'Shelf-Stable Milk', E'1 L', E'cartons', 3.5),
    (E'Juice \u2013 Individual', E'Juice \u2013 Individual', E'Small (1\u20136 units)', E'packages', 2.0),
    (E'Juice \u2013 Individual', E'Juice \u2013 Individual', E'Medium (7\u201312 units)', E'packages', 4.0),
    (E'Juice \u2013 Individual', E'Juice \u2013 Individual', E'Large (13+ units)', E'packages', 6.0),
    (E'Juice \u2013 Larger Format', E'Juice \u2013 Larger Format', E'Small (500 mL\u20131 L)', E'bottles', 2.0),
    (E'Juice \u2013 Larger Format', E'Juice \u2013 Larger Format', E'Medium (1.01\u20132 L)', E'bottles', 3.0),
    (E'Juice \u2013 Larger Format', E'Juice \u2013 Larger Format', E'Large (2+ L)', E'bottles', 4.0),
    (E'Drink Mixes', E'Drink Mixes', E'Small (1\u20136 packets/servings)', E'packages', 2.0),
    (E'Drink Mixes', E'Drink Mixes', E'Medium (7\u201312 packets/servings)', E'packages', 3.5),
    (E'Drink Mixes', E'Drink Mixes', E'Large (13+ packets/servings)', E'packages', 5.0),
    (E'Tortillas / Wraps', E'Tortillas / Wraps', E'Small (1\u20136 units)', E'packages', 2.5),
    (E'Tortillas / Wraps', E'Tortillas / Wraps', E'Medium (7\u201312 units)', E'packages', 3.5),
    (E'Tortillas / Wraps', E'Tortillas / Wraps', E'Large (13+ units)', E'packages', 5.0),
    (E'Pita / Flatbread', E'Pita / Flatbread', E'Small (1\u20136 units)', E'packages', 2.0),
    (E'Pita / Flatbread', E'Pita / Flatbread', E'Medium (7\u201312 units)', E'packages', 3.5),
    (E'Pita / Flatbread', E'Pita / Flatbread', E'Large (13+ units)', E'packages', 5.0),
    (E'Shelf-Stable Snacks \u2013 Other', E'Shelf-Stable Snacks \u2013 Other', E'Small', E'packages', 2.0),
    (E'Shelf-Stable Snacks \u2013 Other', E'Shelf-Stable Snacks \u2013 Other', E'Medium', E'packages', 3.5),
    (E'Shelf-Stable Snacks \u2013 Other', E'Shelf-Stable Snacks \u2013 Other', E'Large', E'packages', 5.0),
    (E'Fresh Fruit', E'Fresh Fruit', E'Individual', E'each', 0.5),
    (E'Fresh Fruit', E'Fresh Fruit', E'Bag or package', E'bags', 4.0),
    (E'Fresh Fruit', E'Fresh Fruit', E'Case or bulk', E'cases', 30.0),
    (E'Fresh Vegetables', E'Fresh Vegetables', E'Individual', E'each', 0.75),
    (E'Fresh Vegetables', E'Fresh Vegetables', E'Bag or package', E'bags', 3.0),
    (E'Fresh Vegetables', E'Fresh Vegetables', E'Case or bulk', E'cases', 25.0),
    (E'Bread / Bakery', E'Bread / Bakery', E'Individual', E'each', 2.0),
    (E'Bread / Bakery', E'Bread / Bakery', E'Small package', E'packages', 3.0),
    (E'Bread / Bakery', E'Bread / Bakery', E'Large or bulk package', E'packages', 5.0),
    (E'Specialty / Allergen-Friendly', E'Specialty / Allergen-Friendly', E'Small', E'packages', 3.0),
    (E'Specialty / Allergen-Friendly', E'Specialty / Allergen-Friendly', E'Medium', E'packages', 5.0),
    (E'Specialty / Allergen-Friendly', E'Specialty / Allergen-Friendly', E'Large', E'packages', 8.0),
    (E'Baby / Toddler Food', E'Baby / Toddler Food', E'Small', E'packages', 2.0),
    (E'Baby / Toddler Food', E'Baby / Toddler Food', E'Medium', E'packages', 4.0),
    (E'Baby / Toddler Food', E'Baby / Toddler Food', E'Large', E'packages', 7.0),
    (E'Hygiene / Non-Food', E'Hygiene / Non-Food', E'Small', E'packages', 2.0),
    (E'Hygiene / Non-Food', E'Hygiene / Non-Food', E'Medium', E'packages', 5.0),
    (E'Hygiene / Non-Food', E'Hygiene / Non-Food', E'Large', E'packages', 10.0),
    (E'Other', E'Other', E'Small', E'packages', 2.0),
    (E'Other', E'Other', E'Medium', E'packages', 4.0),
    (E'Other', E'Other', E'Large', E'packages', 7.0);

  res := public.import_items(o, (
    select jsonb_agg(jsonb_build_object('category', cat, 'name', name, 'variant', variant, 'unit', unit)) from f4k));
  if (res ->> 'ok')::boolean is not true then raise exception 'Import failed: %', res; end if;

  update public.items i set unit_value = f.price
    from f4k f
    where i.organization_id = o and i.name = f.name and coalesce(i.attributes ->> 'variant', '') = f.variant and f.price is not null;

  select count(*), count(unit_value) into n_items, n_priced from public.items where organization_id = o;
  if n_items <> (select count(*) from f4k) then raise exception 'expected % items, found %', (select count(*) from f4k), n_items; end if;
  if n_priced <> (select count(*) from f4k where price is not null) then raise exception 'some values were not set (%)', n_priced; end if;
end $$;
