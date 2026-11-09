-- Feedback can be for the organization's own admins, or for the people who build the app.
-- Feedback for the builders is never shown to the organization's admins. The sender still
-- sees what they sent; the builders read it in the Supabase dashboard.

alter table public.feedback
  add column audience text not null default 'organization' check (audience in ('organization', 'builder'));

drop policy feedback_select on public.feedback;
create policy feedback_select on public.feedback for select to authenticated
  using (
    user_id = auth.uid()
    or (audience = 'organization' and app.has_role(organization_id, array['admin']))
  );

drop policy feedback_update on public.feedback;
create policy feedback_update on public.feedback for update to authenticated
  using (audience = 'organization' and app.has_role(organization_id, array['admin']))
  with check (audience = 'organization' and app.has_role(organization_id, array['admin']));
