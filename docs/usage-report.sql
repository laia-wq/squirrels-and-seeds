-- Who is using Squirrels & Seeds, from the database itself (no tracker needed).
-- Run in the Supabase SQL editor. It only reads.
--
-- people_signed_in:   people in the organization (other than Laia's own aliases) who have ever signed in
-- invites_pending:    invitations nobody has used yet
-- last_sign_in:       the most recent sign-in by any of those people
-- entries_7d_by_their_staff: donations, give-outs, counts and moves their own people recorded in the last 7 days
--                     (the made-up example history in demo organizations is not counted)
select o.name,
       (select count(distinct u.id) from public.memberships m join auth.users u on u.id = m.user_id
         where m.organization_id = o.id and m.revoked_at is null and u.last_sign_in_at is not null
           and u.email not like 'laia.lehmann%') as people_signed_in,
       (select count(*) from public.invitations v
         where v.organization_id = o.id and v.accepted_at is null and v.email not like 'laia.lehmann%') as invites_pending,
       (select max(u.last_sign_in_at)::date from public.memberships m join auth.users u on u.id = m.user_id
         where m.organization_id = o.id and u.email not like 'laia.lehmann%') as last_sign_in,
       (select count(*) from public.transactions t
         where t.organization_id = o.id and t.created_at > now() - interval '7 days'
           and t.created_by in (select m.user_id from public.memberships m join auth.users u on u.id = m.user_id
                                 where m.organization_id = o.id and u.email not like 'laia.lehmann%')) as entries_7d_by_their_staff
from public.organizations o
where not o.demo_public
order by last_sign_in desc nulls last;
