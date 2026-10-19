-- Supabase's security advisor flags trigger helper functions that do not pin their
-- search_path. They only touch our own tables and built-ins, so pinning it to `public`
-- changes no behaviour and removes the warning.

alter function app.check_line() set search_path = public;
alter function app.check_movement_org() set search_path = public;
alter function app.stamp_helper() set search_path = public;
alter function app.reject_change() set search_path = public;
alter function app.protect_last_admin() set search_path = public;
