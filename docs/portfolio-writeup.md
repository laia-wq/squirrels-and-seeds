# Squirrels & Seeds

*Inventory and donation tracking for small food banks and nonprofits.*

Squirrels & Seeds is a tool that helps small nonprofits keep track of what comes in, what goes out, and what they need
next. I built it after running two donation drives that moved about $50,000 in goods to libraries, Indigenous schools,
shelters and families. It was a very satisfying experience, but keeping track of everything was hard, and with no real data
I couldn't show what we'd achieved or see where we could have done more. I wanted nonprofits to have what I didn't: records
they can learn from, so their impact can grow.

**What it does**
- Photo entry: take a picture of an item and an AI model suggests what it is, for a volunteer to confirm. There's no
  per-use cost, because the model runs on my own hardware
- Voice entry: say "twelve cans of corn and two bags of rice" and it becomes item lines to confirm, also at no per-use cost
- Receive and give out in a few taps, on shared tablets with a volunteer login
- Barcode scanning, including 14-digit case codes
- Counts that say how they're known: exact, approximate, or location only
- A needs list and food drives that update from stock
- Low-stock email alerts
- Best-before and frozen dates, programs, and ready-made boxes
- CSV import and export

**What nonprofits asked for**
I designed it by talking to local nonprofits and building a demo for each one. Reception House wanted barcode scanning,
low-stock alerts and a "given to" field, and all three shipped within four days. Kinbridge's nutrition team asked for expiry
prompts, which became programs and best-before dates the next day. Food4Kids sent their food value list, so I imported 117
items with dollar values, and their first logged donation was worth an estimated $249.40. Over the first three weeks I ran
seven rounds of pilot feedback, and each one removed fields, jargon or steps.

**How it's built**
The front end is React, TypeScript and Vite. The backend is Supabase (Postgres), and the site is hosted on Cloudflare Pages.
I started with a single-file prototype and rebuilt it on this stack before real organizations used it. The data is organized
in layers: reference data like items, places and categories; plans like needs and drives; recorded events like receiving,
giving out, moving, counting and correcting; and views calculated from those events. A few choices shaped the rest:

- Stock is a ledger that's only ever added to, not editable counts. A mistake is fixed with a reversing entry, so every
  number traces back to a record and history is never erased.
- Every save goes through a database function with a unique request ID, so a double tap or a retry can't record the same
  donation twice.
- Each organization's data is separated inside the database by row-level security, with dozens of policies, so isolation
  doesn't depend on app code getting it right. The data is hosted in Canada. Shared tablets use a restricted volunteer
  login, and staff sign in by emailed code, since email security scanners kept using up magic links.
- Postgres sends email through Resend, so a message from the contact form lands in my inbox the moment it's saved, and an
  hourly scheduled job sends low-stock alerts. The API key sits in Supabase Vault, and a failed email never blocks a save.
- Barcode scanning uses the browser's built-in detector and falls back to a WebAssembly reader on phones that don't have
  one, so it works on any phone.
- A load test with 90,000 stock movements showed that every page load scanned all organizations' rows and re-added the whole
  ledger. I added the missing indexes, kept a running balance up to date with a trigger, and moved the chart totals into the
  database. Today the stock query over 90,000 movements takes about 0.2 seconds, and the full set of chart totals about one
  second.
- There are 32 database migrations and 9 database test files, a WCAG 2.2 AA accessibility pass, and a generator that builds a
  realistic demo organization from a short spec file.
- To keep the tool free for nonprofits, photo and voice entry run on an open-weight vision-language model, Qwen3.8 27B,
  served by Ollama on my own NVIDIA DGX Spark (128 GB of unified memory) instead of a paid API. That removes the per-use
  cost and keeps the photos and transcribed sentences on hardware I control in Canada. The model is asked for structured
  output that's validated before the app uses it, and a volunteer confirms every suggestion, so a wrong guess is never
  saved silently.

**Where it stands**
It's in the pilot stage: I've set up 20 organizations, and people at about 10 of them have signed in.
