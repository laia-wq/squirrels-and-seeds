-- An email to Laia each time someone sends a message through the contact form, sent with Resend.
--
-- How it works: when a row is added to public.inquiries, this trigger asks Resend (through the pg_net extension) to
-- send a plain-text email. Replying to that email goes straight to the person who wrote in (Reply-To is their address).
--
-- The Resend API key is NOT in this file. Put it in Supabase's Vault yourself, once:
--   select vault.create_secret('<your Resend API key>', 'resend_api_key');
-- Until that is done, or if Resend is down, nothing is sent and the message is still saved (an email problem can never
-- stop a message from being saved).
--
-- Resend's free "onboarding@resend.dev" sender can only email the address the Resend account was created with.
-- That is why the alert goes to one fixed address (change `alert_to` below if the Resend account uses another).

create extension if not exists pg_net;
create extension if not exists supabase_vault;

create or replace function public.notify_new_inquiry()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  alert_to constant text := 'laia.lehmanngimenez@gmail.com';
  api_key text;
  who text;
  subject text;
  body text;
begin
  select decrypted_secret into api_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if api_key is null or api_key = '' then
    return new;
  end if;

  who := left(regexp_replace(new.organization || ' (' || new.contact_name || ')', '[\r\n]+', ' ', 'g'), 150);
  subject := 'New message from ' || who;
  body := concat_ws(E'\n',
    'Someone wrote to you through squirrelsandseeds.com.',
    '',
    'Name: ' || new.contact_name,
    'Organization: ' || new.organization,
    'Email: ' || new.email,
    case when new.phone is not null then 'Phone: ' || new.phone end,
    case when new.best_time is not null then 'Best time to talk: ' || new.best_time end,
    '',
    case when new.what_you_do is not null then 'What they do:' || E'\n' || new.what_you_do || E'\n' end,
    case when new.how_you_track is not null then 'How they track donations today:' || E'\n' || new.how_you_track || E'\n' end,
    case when new.questions is not null then 'Questions or anything else:' || E'\n' || new.questions || E'\n' end,
    'Reply to this email to answer them. All messages are also saved in Supabase (Table Editor, "inquiries").'
  );

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || api_key),
    body := jsonb_build_object(
      'from', 'Squirrels & Seeds <onboarding@resend.dev>',
      'to', jsonb_build_array(alert_to),
      'reply_to', new.email,
      'subject', subject,
      'text', body
    )
  );
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.notify_new_inquiry() from public, anon, authenticated;

drop trigger if exists inquiries_notify on public.inquiries;
create trigger inquiries_notify
  after insert on public.inquiries
  for each row execute function public.notify_new_inquiry();
