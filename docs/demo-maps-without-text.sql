-- DEMO ONLY. The app now shows area names as labels on the map, so the pictures made by the demo scripts no longer
-- carry the names in the picture itself (they would show twice). Run once after the demo scripts, or after rebuilding a demo with an older script.
update public.locations
   set map_image = regexp_replace(map_image, '%3Ctext.*?%3C/text%3E', '', 'g')
 where map_image like 'data:image/svg+xml%' and map_image like '%3Ctext%';
