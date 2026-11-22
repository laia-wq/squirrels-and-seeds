-- DEMO ONLY. Switches every feature on in every demo organization (not the real ones): the full set of features, every Home card, and
-- every optional detail asked when a donation comes in. New demos get the same from docs/demo-generator/build.js.
update public.org_settings s
   set enabled_capabilities = array['stock', 'giveout', 'needs', 'drives', 'supporters', 'value', 'kits', 'maps'],
       home_cards = array['actions', 'attention', 'needs', 'activity'],
       receive_fields = jsonb_build_object('donor', 'optional', 'level', 'optional', 'where', 'optional',
                                           'minimum', 'optional', 'expiry', 'optional', 'frozen', 'optional')
 where s.organization_id in (select id from public.organizations where name in (
        'Habitat ReStore (demo)', 'oneROOF Youth Services', 'Guelph-Wellington Women in Crisis (demo)',
        'Mount Forest Community Pantry (demo)', 'Hope House Guelph (demo)', 'Food Bank of Waterloo Region (demo)',
        'Marillac Place (demo)', 'Reception House (demo)', 'Community Food Pantry (demo)', 'KinBridge',
        'Food4Kids Waterloo Region (demo)', 'FACS Foundation (demo)', 'Family Support Storefront (demo)'));
