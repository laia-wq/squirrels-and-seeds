-- A link for a drive, where people can donate or sign up. It is shown on the drive and added to the
-- text staff copy to post on social media.

alter table public.drives add column link text check (link is null or length(link) <= 500);
