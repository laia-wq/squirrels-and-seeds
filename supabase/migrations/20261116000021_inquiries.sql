-- Messages from nonprofits who would like to talk first (the form at the bottom of the public home page).
--
-- Visitors are not signed in, so they cannot read or write this table directly: Row Level Security is on and there are
-- no policies, and the table's privileges are removed. The only way in is submit_inquiry(), which checks the input,
-- ignores bots (a hidden field that people never see), and limits how many messages one address or the whole site
-- can send. The messages are read in the Supabase dashboard (Table Editor, "inquiries").

create table if not exists public.inquiries (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  contact_name  text not null check (char_length(btrim(contact_name)) between 1 and 120),
  organization  text not null check (char_length(btrim(organization)) between 1 and 160),
  email         text not null check (char_length(email) <= 200 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone         text check (char_length(phone) <= 40),
  what_you_do   text check (char_length(what_you_do) <= 2000),
  how_you_track text check (char_length(how_you_track) <= 2000),
  questions     text check (char_length(questions) <= 3000),
  best_time     text check (char_length(best_time) <= 200),
  status        text not null default 'new' check (status in ('new', 'replied', 'set up', 'not now'))
);

comment on table public.inquiries is 'Messages from nonprofits who want to talk first. Written only by submit_inquiry(); read in the dashboard.';

create index if not exists inquiries_created_at_idx on public.inquiries (created_at desc);

alter table public.inquiries enable row level security;
revoke all on public.inquiries from public, anon, authenticated;

create or replace function public.submit_inquiry(
  p_name      text,
  p_org       text,
  p_email     text,
  p_phone     text default null,
  p_what      text default null,
  p_track     text default null,
  p_questions text default null,
  p_time      text default null,
  p_website   text default null
)
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  -- Bots fill in every field, including the hidden one. They are told it worked and nothing is saved.
  if btrim(coalesce(p_website, '')) <> '' then
    return;
  end if;

  if (select count(*) from public.inquiries where lower(email) = lower(btrim(p_email)) and created_at > now() - interval '1 day') >= 3 then
    raise exception 'That address has already sent a few messages today. Please try again tomorrow.' using errcode = '53400';
  end if;
  if (select count(*) from public.inquiries where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Too many messages right now. Please try again a little later.' using errcode = '53400';
  end if;

  insert into public.inquiries (contact_name, organization, email, phone, what_you_do, how_you_track, questions, best_time)
  values (
    btrim(p_name),
    btrim(p_org),
    btrim(p_email),
    nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(btrim(coalesce(p_what, '')), ''),
    nullif(btrim(coalesce(p_track, '')), ''),
    nullif(btrim(coalesce(p_questions, '')), ''),
    nullif(btrim(coalesce(p_time, '')), '')
  );
end;
$$;

revoke all on function public.submit_inquiry(text, text, text, text, text, text, text, text, text) from public;
grant execute on function public.submit_inquiry(text, text, text, text, text, text, text, text, text) to anon, authenticated;
