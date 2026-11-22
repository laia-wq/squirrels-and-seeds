# Deploying Squirrels & Seeds for a pilot

About 1 to 2 hours the first time. You need: a Supabase account, a GitHub account, a host for the web app (Cloudflare Pages, Netlify or Vercel all work), a domain or the free address the host gives you, and an email-sending service for sign-in emails.

Never reuse the outreach/interview tracker's Supabase project. This product gets its own.

## 1. Create the Supabase project

1. Sign in at supabase.com and create an organization for the product, then **New project**.
2. Name it for the product (for example `squirrels-and-seeds-pilot`).
3. **Region:** pick **Canada (Central)** so data stays in Canada (important for privacy law; confirm with your own privacy review).
4. Choose a long random **database password** and save it in a password manager. You rarely need it, but you cannot recover it.
5. **Plan:** use a paid plan (Pro) once any real organization's data goes in. The free plan pauses projects after a period of inactivity and does not include the daily backups you want for a pilot. Check current pricing on supabase.com/pricing.
6. When it finishes creating, open **Project Settings, API** and note:
   - the **Project URL** (public)
   - the **anon / publishable key** (public, safe in the web app)
   - Never put the **service_role / secret key** in the app or this repository.
   - Also note the **Project ref** (the short id in the URL).

## 2. Load the database

From this repository on your computer:

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

`db push` applies the six migrations in `supabase/migrations`. Check **Table editor** to see the tables, and **Authentication, Policies** to see row-level security switched on for every table.

Do not run the local test fixtures against the real project. The tests only run against the local stack (`npm run db:test`).

## 3. Configure sign-in (Authentication)

1. **URL Configuration:** set **Site URL** to your final web address (for example `https://pantry.example.org`). Add the same address, and `http://localhost:5173` for development, to **Redirect URLs**. Magic links fail without this.
2. **Sign In / Providers:** keep **Email** on. Turn on **Allow anonymous sign-ins** (shared tablets need it). Turn on **Confirm email** if shown.
3. **SMTP:** the built-in email sender is only for testing and has a very low hourly limit, so real sign-in links will fail for a team. Under **Authentication, SMTP Settings**, add a sending service (for example Postmark, Resend, Brevo or Amazon SES) with a verified sending domain. Send yourself a test sign-in link before going further.
4. **Rate limits:** leave the defaults. Review **Authentication, Rate Limits** and keep anonymous sign-ins limited.
5. **Email template:** edit the **Magic Link** template so the wording is friendly and names your organization.

## 4. Deploy the web app

Pick one host. All three build with the same settings.

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | 20 or newer |
| Environment variable | `VITE_SUPABASE_URL` = your Project URL |
| Environment variable | `VITE_SUPABASE_ANON_KEY` = your anon/publishable key |

1. Push this repository to a **private** GitHub repository (create it empty, then `git remote add origin ...` and `git push -u origin main`).
2. In Cloudflare Pages, Netlify or Vercel choose **Import from Git**, select the repository, enter the settings above, and deploy.
3. Add your domain (optional) and make sure it matches the Site URL from step 3.
4. Open the deployed address on a phone and a laptop.

## 5. Create the first organization

1. Open the live site, enter your email, and use the sign-in link. You become an admin of a new organization after the short setup.
2. **Team, Invite someone** to add staff and volunteers (copy the message and send it to them yourself).
3. **Team, Shared tablets** to add a counter tablet, then open the link on that tablet.

## 6. Before real data goes in

- [ ] Backups: in **Database, Backups**, confirm daily backups are on. Do one practice restore into a throwaway project so you know it works.
- [ ] Privacy: have your privacy review done (likely PIPEDA in Canada) and write a short notice for donors. Do not store beneficiary details.
- [ ] Two admins: invite a second admin so nobody is locked out.
- [ ] Test every role on a real phone: admin, staff, volunteer, and a shared tablet.
- [ ] Test the failure cases: a wrong setup code, a revoked tablet, a removed team member.
- [ ] Export check: from Settings, export stock, activity and needs, and open them in a spreadsheet.
- [ ] Decide who answers questions during the pilot and how problems are reported.

### Firewall and abuse protection

- **Headers (done in the repo):** `public/_headers` sets a content security policy, clickjacking and sniffing protection, and HSTS on every page.
- **Cloudflare (dashboard, a few minutes):** under **Security**, turn on **Bot Fight Mode** and **Security level: Medium**. Under **Security, WAF, Rate limiting rules**, add a rule that limits `squirrelsandseeds.com/auth/*` and the contact form to about 10 requests a minute per IP.
- **Sign-in captcha (optional):** add a free **Turnstile** widget in Cloudflare, then paste its secret in Supabase under **Authentication, Attack Protection, Captcha** and add the site key to the sign-in form.
- **Supabase:** keep **Authentication, Rate Limits** at the defaults, and keep anonymous sign-ins limited (the public demo uses them).

## 7. Updating the app and the database later

- **App changes:** push to GitHub and the host redeploys.
- **Database changes:** add a new numbered file in `supabase/migrations`, test it locally (`npm run db:reset`, `npm run db:test`), then `npx supabase db push`. Never edit a migration that has already been pushed.

## Costs to expect

A paid Supabase project (about 25 USD per month at the time of writing), free web hosting on any of the three hosts, a small amount or nothing for email sending at pilot volumes, and a domain name (about 15 to 25 CAD per year, optional). Check current prices before committing.

## Known limits to tell pilot organizations about

- Invitation and reminder emails are not sent by the app. Invitations are copied and sent by hand.
- A person belongs to one organization at a time.
- No offline mode. The app needs a connection; if it drops, entries are not saved until it returns.
- Shared-tablet setup codes are not rate-limited (they are random, single-use and expire after 24 hours).
- Accessibility has been checked with automated tools and keyboard testing, not yet with real screen readers.
