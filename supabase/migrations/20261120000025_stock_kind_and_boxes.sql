-- Two kinds of stock, and ready-made boxes and bags.
--
-- 1. An item is either "everyday" stock (comes in and goes out all the time) or "long-term" stock (frozen food and
--    shelf-stable goods that sit for a while). The inventory can show the two apart.
-- 2. A box (or bag, or hamper) is a saved list of items and amounts. Giving one out fills the give-out cart in one tap,
--    so a team that hands out the same bag every time does not pick every item again.

alter table public.items add column stock_kind text not null default 'everyday'
  check (stock_kind in ('everyday', 'longterm'));

create table public.boxes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  note             text,
  created_at       timestamptz not null default now(),
  archived_at      timestamptz
);
create unique index boxes_org_name_idx on public.boxes (organization_id, lower(btrim(name))) where archived_at is null;

create table public.box_lines (
  id               uuid primary key default gen_random_uuid(),
  box_id           uuid not null references public.boxes (id) on delete cascade,
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  item_id          uuid not null references public.items (id),
  quantity         numeric not null check (quantity > 0),
  unique (box_id, item_id)
);
create index box_lines_box_idx on public.box_lines (box_id);

-- A box line can only use an item and a box of its own organization.
create or replace function app.check_box_line()
returns trigger
language plpgsql
as $$
begin
  if not exists (select 1 from public.boxes b where b.id = new.box_id and b.organization_id = new.organization_id)
     or not exists (select 1 from public.items i where i.id = new.item_id and i.organization_id = new.organization_id) then
    raise exception 'Unknown item or box' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger box_lines_check before insert or update on public.box_lines
  for each row execute function app.check_box_line();

alter table public.boxes enable row level security;
alter table public.box_lines enable row level security;

create policy boxes_select on public.boxes for select to authenticated using (app.is_member(organization_id));
create policy boxes_insert on public.boxes for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy boxes_update on public.boxes for update to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));

create policy box_lines_select on public.box_lines for select to authenticated using (app.is_member(organization_id));
create policy box_lines_insert on public.box_lines for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy box_lines_update on public.box_lines for update to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']))
  with check (app.has_role(organization_id, array['admin', 'staff']));
create policy box_lines_delete on public.box_lines for delete to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']));

revoke all on public.boxes, public.box_lines from anon, authenticated;
grant select, insert, update on public.boxes to authenticated;
grant select, insert, update, delete on public.box_lines to authenticated;

create trigger audit_boxes after insert or update or delete on public.boxes
  for each row execute function app.audit_change();
