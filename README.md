# Squirrels & Seeds

One configurable platform for small nonprofits: exact stock from an append-only ledger,
approximate and location-only tracking, needs, drives and supporters.
Architecture proposal: see the "Squirrels & Seeds: Final Architecture Proposal" doc.

## Status: Phases 0 to 2

- Phase 0: tenancy, roles, row-level security, audit log, ledger tables.
- Phase 1: receive, give out, move, stock check and undo through database functions; stock positions with freshness.
- Phase 2: level (Low, Okay, Plenty) and location-only tracking, derived Needs plus posted needs, goal-based onboarding, Settings, CSV import and export.
- pgTAP tests cover isolation, roles, ledger immutability, overrides, undo, tracking-mode rules, CSV import and drive progress.
- Phase 3: drives with targets, promises (pledges) and drop-off points; receipts linked to a drive, donor and pledge; progress that never mixes units; supporters with giving history and staff-only contact details; follow-ups; copy a drive for next year.
- Team access: invite people by email with a role and allowed places (they are added automatically when they sign in with that email); shared-tablet stations with one-time setup codes that an admin can switch off; a guard so an organization always has an admin; a Who is helping today? label on tablet entries.
- 310 database tests in total.
- Not built yet: kits, value estimates, pickup screens (Phase 4); sending invitation and reminder emails (invitations are copied and sent by hand); being a member of several organizations at once.

## Local setup

1. Install and start Docker Desktop.
2. `npm install`
3. `npm run db:start` (first run downloads images), then copy the printed API URL and anon key into `.env.local` (see `.env.example`).
4. `npm run db:test` runs the database tests.
5. `npm run dev`. Sign-in emails appear in the local Inbucket mailbox printed by `db:start`.

## Production

Use a **new, separate** Supabase project (never the outreach/interview tracker). Pick a Canadian region.
Apply migrations with `npx supabase link` then `npx supabase db push`.

## Known Phase 0 limits

- Posting functions (receive, give out, move, count, undo) arrive in Phase 1; clients cannot write events directly yet.
- Deleting an organization is blocked by the append-only triggers; a documented erase procedure is needed before a pilot.
- Station (shared tablet) accounts exist as a role, but the admin flow that creates them is not built yet.

## Accessibility

Target: WCAG 2.2 AA. Checked so far:

- **Automated:** axe-core (WCAG 2.0/2.1/2.2 A and AA plus best practice) finds nothing on every screen, in light, dark, and the system dark setting, on desktop and phone widths, including drawers, dialogs, forms, sign-in, tablet setup and onboarding. Re-run with `scripts/a11y-sweep.js` (see the header of that file).
- **Keyboard:** skip link; focus moves to the page after changing screens and the tab title follows; dialogs and drawers trap Tab, close on Escape and return focus; Needs and Drives tabs use arrow keys; undo messages stay up for 30 seconds and can be dismissed.
- **Reflow:** no horizontal scrolling down to 320 px wide.
- **Not done yet:** a real screen-reader pass (VoiceOver, TalkBack, NVDA), 400% browser zoom on a real device, and testing with people who use assistive technology.

## Team access

- **Invite someone:** Team, then Invite. Copy the message to them. They open the app, ask for a sign-in link with that email, and are added with the role you chose. Unused invitations expire after 14 days.
- **Shared tablet:** Team, then add a tablet, then open the link or enter the code on the tablet (sign-in screen, "Use a setup code"). The code works once and expires after 24 hours. Switch the tablet off in Team at any time.
- **Production checklist:** enable *Anonymous sign-ins* in the Supabase dashboard (Authentication, Sign In / Providers); set the site URL and redirect URLs to your real address; configure SMTP so sign-in emails are delivered; use a paid plan and a Canadian region.
- **Local testing:** `.\scripts\dev-login.ps1 -Email someone@example.test -Port 5173` prints a URL that opens the app signed in as that test user (local stack only).
- **Known limits:** setup codes are not rate-limited yet (they are 48-bit, single-use and expire); the helper name is a label, not proof of identity.