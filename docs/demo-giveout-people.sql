-- DEMO ONLY. Gives the give-outs of the demo organizations different people, so the Give-out log has someone to show.
-- New demos get this from docs/demo-generator/build.js. Safe to run again.
do $$
begin
  alter table public.transactions disable trigger transactions_append_only;
  update public.transactions t
     set helper_name = (array['Maria L.', 'Dev P.', 'Sam K.', 'Priya N.', 'Jordan T.'])[1 + abs(hashtext(t.id::text)) % 5]
   where t.kind = 'give'
     and t.organization_id in (select id from public.organizations where name in (
        'Habitat ReStore (demo)', 'oneROOF Youth Services', 'Guelph-Wellington Women in Crisis (demo)',
        'Mount Forest Community Pantry (demo)', 'Hope House Guelph (demo)', 'Food Bank of Waterloo Region (demo)',
        'Marillac Place (demo)', 'Reception House (demo)', 'Community Food Pantry (demo)', 'KinBridge',
        'Food4Kids Waterloo Region (demo)', 'FACS Foundation (demo)', 'Family Support Storefront (demo)'));
  alter table public.transactions enable trigger transactions_append_only;
end $$;
