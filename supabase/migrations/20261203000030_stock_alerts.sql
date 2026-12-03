-- Running-low alerts by email and Microsoft Teams.
--
-- An admin enters up to 10 email addresses and, optionally, a Teams "workflow" webhook address. About once an hour
-- (only between 8 AM and 8 PM Toronto time) the database checks each organization that has set this up. When an item has
-- become low since the last message, it sends one short message listing everything that is low. If items stay low it
-- repeats that message once a week, never more often. Nothing is sent when nothing is low.
--
-- Email goes through Resend, the same way the contact-form alert does (see the inquiry_alerts migration). The Resend key
-- is NOT in this file. It is read from Supabase's Vault (secret name: resend_api_key). The sender address can be changed
-- with an optional Vault secret named alert_from; otherwise it is "Squirrels & Seeds <no-reply@mail.laialehmann.com>",
-- which must be a sender Resend has verified. If the key is missing or Resend is down nothing is sent and nothing breaks.
--
-- The Teams message is a plain Adaptive Card posted to the webhook address (Teams: channel, Workflows, "Post to a channel
-- when a webhook request is received"). Only Microsoft addresses are accepted, so the database can never be pointed at
-- anything else.

create extension if not exists pg_net;
create extension if not exists supabase_vault;

create table public.org_alerts (
  organization_id  uuid primary key references public.organizations (id) on delete cascade,
  emails           text[] not null default '{}' check (cardinality(emails) <= 10),
  teams_webhook    text check (teams_webhook is null or char_length(teams_webhook) <= 2000),
  -- The items that were low when the last message went out, so the next one is only sent when something new is low
  last_items       uuid[] not null default '{}',
  last_sent_at     timestamptz,
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid()
);

alter table public.org_alerts enable row level security;
-- The webhook address works like a password, so only admins can read it.
create policy org_alerts_select on public.org_alerts for select to authenticated
  using (app.has_role(organization_id, array['admin']));
revoke all on public.org_alerts from anon, authenticated;
grant select (organization_id, emails, teams_webhook, last_sent_at, updated_at) on public.org_alerts to authenticated;

-- Save the addresses. Admins only. Passing an empty list and no webhook turns the alerts off.
create or replace function public.set_stock_alerts(org uuid, emails text[], teams_webhook text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  clean text[];
  hook text := nullif(btrim(coalesce(teams_webhook, '')), '');
begin
  perform app.require_member(org, array['admin']);
  select coalesce(array_agg(distinct lower(btrim(e))), '{}') into clean
    from unnest(coalesce(emails, '{}')) e where btrim(e) <> '';
  if cardinality(clean) > 10 then
    raise exception 'Up to 10 email addresses' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(clean) e where e !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' or char_length(e) > 200) then
    raise exception 'One of the email addresses does not look right' using errcode = '23514';
  end if;
  if hook is not null and hook !~* '^https://[a-z0-9.-]+\.(logic\.azure\.com|webhook\.office\.com|powerplatform\.com)(:443)?/[^\s]*$' then
    raise exception 'That does not look like a Teams workflow address' using errcode = '23514';
  end if;
  insert into public.org_alerts (organization_id, emails, teams_webhook, updated_by)
  values (org, clean, hook, auth.uid())
  on conflict (organization_id) do update
    set emails = excluded.emails, teams_webhook = excluded.teams_webhook, updated_at = now(), updated_by = auth.uid(),
        -- New addresses should hear about what is already low, so start the memory fresh
        last_items = '{}', last_sent_at = null;
end;
$$;
revoke all on function public.set_stock_alerts(uuid, text[], text) from public, anon;
grant execute on function public.set_stock_alerts(uuid, text[], text) to authenticated;

-- Build and send one organization's message. `test` sends right now, even when nothing is low.
create or replace function app.send_stock_alert(org uuid, test boolean default false)
returns boolean
language plpgsql security definer set search_path = public, extensions
as $$
declare
  a public.org_alerts%rowtype;
  org_name text;
  api_key text;
  sender text;
  low record;
  ids uuid[] := '{}';
  lines text[] := '{}';
  facts jsonb := '[]'::jsonb;
  line text;
  n int;
  subject text;
  body text;
  sent boolean := false;
begin
  select * into a from public.org_alerts where organization_id = org;
  if not found or (cardinality(a.emails) = 0 and a.teams_webhook is null) then
    return false;
  end if;
  select name into org_name from public.organizations where id = org;

  for low in
    select s.item_id, s.name, s.unit, s.mode, s.exact_total, s.minimum, s.lowest_level
    from public.item_state s
    where s.organization_id = org and s.state = 'short'
    order by s.name
    limit 200
  loop
    ids := ids || low.item_id;
    line := low.name || ': ' ||
      case
        when low.exact_total is not null then
          trim(trailing '.' from trim(trailing '0' from round(low.exact_total, 2)::text)) || ' ' || low.unit || ' left'
          || case when low.minimum is not null then ' (keep at least ' || trim(trailing '.' from trim(trailing '0' from round(low.minimum, 2)::text)) || ')' else '' end
        when low.lowest_level = 'out' then 'none left'
        else 'running low'
      end;
    lines := lines || line;
    if jsonb_array_length(facts) < 25 then
      facts := facts || jsonb_build_array(jsonb_build_object('type', 'TextBlock', 'text', '• ' || line, 'wrap', true, 'spacing', 'Small'));
    end if;
  end loop;
  n := coalesce(cardinality(ids), 0);

  if not test then
    if n = 0 then
      -- Nothing is low: forget the last list so the next time something runs low it is announced
      if cardinality(a.last_items) > 0 then
        update public.org_alerts set last_items = '{}' where organization_id = org;
      end if;
      return false;
    end if;
    -- Only when something new is low, or a weekly reminder while the same items stay low
    if ids <@ a.last_items and a.last_sent_at is not null and a.last_sent_at > now() - interval '7 days' then
      return false;
    end if;
  end if;

  subject := case when test then 'Test: low-stock alerts are working' else
    case when n = 1 then '1 item is running low at ' else n || ' items are running low at ' end || left(org_name, 80) end;
  body := case
    when n = 0 then 'This is a test. Nothing is running low right now, so there is nothing to list. When something does, you will get a message like this one.'
    else array_to_string(lines, E'\n')
  end || E'\n\nOpen Squirrels & Seeds to see everything: https://squirrelsandseeds.com';

  -- Email
  if cardinality(a.emails) > 0 then
    select decrypted_secret into api_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
    select decrypted_secret into sender from vault.decrypted_secrets where name = 'alert_from' limit 1;
    if api_key is not null and api_key <> '' then
      perform net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || api_key),
        body := jsonb_build_object(
          'from', coalesce(nullif(sender, ''), 'Squirrels & Seeds <no-reply@mail.laialehmann.com>'),
          'to', to_jsonb(a.emails),
          'subject', subject,
          'text', body
        )
      );
      sent := true;
    end if;
  end if;

  -- Microsoft Teams
  if a.teams_webhook is not null then
    perform net.http_post(
      url := a.teams_webhook,
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object(
        'type', 'message',
        'attachments', jsonb_build_array(jsonb_build_object(
          'contentType', 'application/vnd.microsoft.card.adaptive',
          'content', jsonb_build_object(
            '$schema', 'http://adaptivecards.io/schemas/adaptive-card.json',
            'type', 'AdaptiveCard',
            'version', '1.4',
            'body', jsonb_build_array(
              jsonb_build_object('type', 'TextBlock', 'text', subject, 'weight', 'Bolder', 'size', 'Medium', 'wrap', true)
            ) || case when n = 0 then jsonb_build_array(jsonb_build_object('type', 'TextBlock', 'text', 'This is a test. Nothing is running low right now.', 'wrap', true))
                      else facts end,
            'actions', jsonb_build_array(jsonb_build_object('type', 'Action.OpenUrl', 'title', 'Open Squirrels & Seeds', 'url', 'https://squirrelsandseeds.com'))
          )
        ))
      )
    );
    sent := true;
  end if;

  if sent and not test then
    update public.org_alerts set last_items = ids, last_sent_at = now() where organization_id = org;
  end if;
  return sent;
exception when others then
  -- An alert problem must never break anything else
  return false;
end;
$$;
revoke all on function app.send_stock_alert(uuid, boolean) from public, anon, authenticated;

-- The "Send a test" button: admins only, right away.
create or replace function public.send_test_stock_alert(org uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  perform app.require_member(org, array['admin']);
  return app.send_stock_alert(org, true);
end;
$$;
revoke all on function public.send_test_stock_alert(uuid) from public, anon;
grant execute on function public.send_test_stock_alert(uuid) to authenticated;

-- The hourly check, in daytime Toronto hours only.
create or replace function app.run_stock_alerts()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  o record;
  h int := extract(hour from (now() at time zone 'America/Toronto'));
begin
  if h < 8 or h >= 20 then
    return;
  end if;
  for o in select organization_id from public.org_alerts where cardinality(emails) > 0 or teams_webhook is not null loop
    perform app.send_stock_alert(o.organization_id, false);
  end loop;
end;
$$;
revoke all on function app.run_stock_alerts() from public, anon, authenticated;

-- Schedule it (pg_cron). If the extension cannot be switched on here, turn it on under Database, Extensions and run
-- the last line by hand.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('stock-alerts', '7 * * * *', 'select app.run_stock_alerts()');
exception when others then
  raise notice 'Could not schedule the hourly check: %', sqlerrm;
end;
$$;
