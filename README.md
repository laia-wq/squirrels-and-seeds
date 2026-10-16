# Squirrels & Seeds

One configurable platform for small nonprofits: exact stock from an append-only ledger,
approximate and location-only tracking, needs, drives and supporters.
Architecture proposal: see the "Squirrels & Seeds: Final Architecture Proposal" doc.

## Status: Phase 0 (foundation)

- `supabase/migrations/20261015000001_foundation.sql`: tenancy, roles, reference data, ledger tables, row-level security, audit log.
- `supabase/tests/database/01_foundation.test.sql`: pgTAP tests for isolation, roles, ledger immutability and invariants.
- `src/`: React + Vite + TypeScript shell using the prototype's design tokens, magic-link login, and organization setup.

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
