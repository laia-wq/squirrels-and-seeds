-- Scanning: a barcode printed on a package is linked once to an item of the organization, and every later scan of the
-- same package finds that item (for receiving and giving out). One barcode belongs to one item per organization, so the
-- same can of beans scanned by two volunteers always lands on the same line.

create table public.item_barcodes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  item_id          uuid not null references public.items (id) on delete cascade,
  code             text not null check (code ~ '^[0-9A-Za-z\-\. ]{4,64}$'),
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid()
);
create unique index item_barcodes_code_idx on public.item_barcodes (organization_id, code);
create index item_barcodes_item_idx on public.item_barcodes (item_id);

-- A barcode can only point at an item of its own organization.
create or replace function app.check_item_barcode()
returns trigger
language plpgsql
as $$
begin
  if not exists (select 1 from public.items i where i.id = new.item_id and i.organization_id = new.organization_id) then
    raise exception 'Unknown item' using errcode = '23514';
  end if;
  new.code := btrim(new.code);
  return new;
end;
$$;
create trigger item_barcodes_check before insert or update on public.item_barcodes
  for each row execute function app.check_item_barcode();

alter table public.item_barcodes enable row level security;

-- Anyone on the team (shared tablets too) can scan and link a barcode while receiving; only admins and staff can remove one.
create policy item_barcodes_select on public.item_barcodes for select to authenticated
  using (app.is_member(organization_id));
create policy item_barcodes_insert on public.item_barcodes for insert to authenticated
  with check (app.has_role(organization_id, array['admin', 'staff', 'volunteer', 'station']));
create policy item_barcodes_delete on public.item_barcodes for delete to authenticated
  using (app.has_role(organization_id, array['admin', 'staff']));

revoke all on public.item_barcodes from anon, authenticated;
grant select, insert, delete on public.item_barcodes to authenticated;

create trigger audit_item_barcodes after insert or delete on public.item_barcodes
  for each row execute function app.audit_change();
