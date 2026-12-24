-- Case barcodes: one barcode can stand for a whole case. A barcode linked to "Canned corn" with 24 units adds 24 cans
-- each time it is scanned, while the barcode on a single can (1 unit, the default) keeps adding one.
-- Existing barcodes keep adding one. Nothing else changes: the same rules decide who can add or remove a barcode.

alter table public.item_barcodes
  add column units integer not null default 1 check (units between 1 and 1000);
