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
- 247 database tests in total.
- Not built yet: kits, value estimates, pickup screens (Phase 4); inviting staff and volunteers; station (shared tablet) accounts; email reminders.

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
