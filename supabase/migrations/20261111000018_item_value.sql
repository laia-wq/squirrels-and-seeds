-- What one of an item is worth, set once when the item is first added. Each later donation of the item
-- is valued from it automatically, so nobody has to type a value every time. Staff only, like the
-- values in History.

alter table public.items add column unit_value numeric check (unit_value is null or unit_value >= 0);
