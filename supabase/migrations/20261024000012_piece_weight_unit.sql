-- An item can be counted one way (bags, boxes, pieces) and also say how much one of them
-- weighs, in whichever weight unit the organization uses. Items counted by weight itself
-- (lb, kg) keep their piece weight in that same unit.

alter table public.items add column piece_weight_unit text
  check (piece_weight_unit is null or char_length(btrim(piece_weight_unit)) between 1 and 20);

update public.items set piece_weight_unit = unit where piece_weight is not null and piece_weight_unit is null;

alter table public.items add constraint items_piece_weight_pair
  check ((piece_weight is null) = (piece_weight_unit is null));
