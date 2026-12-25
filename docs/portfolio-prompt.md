I'm putting together my portfolio for employers and I need a public project description for this project, written in the
same style as the example at the bottom of this message. Use everything you know about this project from this chat, the
files, the git history and any notes or documents you can find. Don't ask me to re-explain what you can look up.

## What I want back

1. **The public text**, saved as a markdown file, ready to paste into my portfolio. Nothing in it that isn't meant for
   employers: no brackets, no placeholders, no notes to me, no tables.
2. **A separate private notes file** with: things I should be able to explain in an interview (about 7 questions with short
   answers), claims you couldn't confirm, numbers to refresh before publishing, and anything I should get permission for.
3. **A short reply** listing what you couldn't verify and what you assumed, so I can check it.

## How to write it

**Structure.** Open with the project name, an italic one-line description, then one paragraph saying what it is and why I
built it. After that, choose sections that fit THIS project. Don't copy the example's sections if they don't apply:
- A product used by real users: "What it does" (bullet list of features) and a section on what users asked for.
- A design or team project: a section on what I was responsible for and the tasks I completed, instead of features.
- A research, hardware or class project: what the problem was, what I did, and what I found.
- A project nobody asked for: skip the user-feedback section.
Always include a technical section ("How it's built" or similar) and a short status section ("Where it stands") that says
honestly what stage it's at. Give each section a plain title that says what the section is about. No clever or poetic titles.

**Tone.** Clear, natural first person, a bit casual, never stiff or salesy. Short sentences. Don't overexplain, and don't
list everything. Pick what matters most.

**Numbers and examples first.** Back claims with real numbers and specific examples (a time, a count, a dollar amount, a
named situation) rather than adjectives. Use bullets for lists of features or technical choices, and prose for everything
else. Don't turn the numbers into a table or a stats list.

**Technical depth.** Enough that an engineer can see the real decisions: the stack, how the project is organized, and the
choices made and why (what the alternative was, what went wrong, what I fixed). Explain each choice in one or two plain
sentences. In bullets, don't use bold lead-in labels. Make each bullet one flowing sentence or two that says what the
thing is and why it matters. Include measured results where they exist.

**Honesty rules.**
- Only state what's true and checkable. Check claims against the code, files, logs or git history before writing them.
- Never invent numbers, users, results, dates or timelines. If a number isn't available, leave the claim out of the public
  text and list it in the private notes.
- Don't write "used by", "adopted by" or "in production" unless it's true today. "Piloted with" or "built for" is fine if
  accurate.
- Don't name people. Name organizations, clients or companies only if I've said it's OK, otherwise keep them generic and
  list it in the private notes.
- Don't claim a feature works unless you've seen evidence it does. If you can't tell, ask me or mark it in the private notes.
- Don't claim data stays in a region, is secure or is private unless you checked how it's actually handled.
- Keep it as short as it can be and still be useful. Roughly 300 to 600 words for the public text.

**Before you write,** if you're missing something that would significantly change the text (who it was for, my role, what
stage it's at), ask me at most 3 short questions first. Otherwise just write it.

## Style example (from my Squirrels & Seeds write-up)

Match this tone, level of detail and use of numbers. Don't copy its sections or wording.

---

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
- Receive and give out in a few taps, on shared tablets with a volunteer login
- Barcode scanning, including 14-digit case codes
- Low-stock email alerts

**What nonprofits asked for**
I designed it by talking to local nonprofits and building a demo for each one. Reception House wanted barcode scanning,
low-stock alerts and a "given to" field, and all three shipped within four days. Food4Kids sent their food value list, so I
imported 117 items with dollar values, and their first logged donation was worth an estimated $249.40. Over the first three
weeks I ran seven rounds of pilot feedback, and each one removed fields, jargon or steps.

**How it's built**
The front end is React, TypeScript and Vite. The backend is Supabase (Postgres), and the site is hosted on Cloudflare Pages.
I started with a single-file prototype and rebuilt it on this stack before real organizations used it. A few choices shaped
the rest:

- Stock is a ledger that's only ever added to, not editable counts. A mistake is fixed with a reversing entry, so every
  number traces back to a record and history is never erased.
- Every save goes through a database function with a unique request ID, so a double tap or a retry can't record the same
  donation twice.
- A load test with 90,000 stock movements showed that every page load scanned all organizations' rows and re-added the whole
  ledger. I added the missing indexes, kept a running balance up to date with a trigger, and moved the chart totals into the
  database. Today the stock query over 90,000 movements takes about 0.2 seconds.

**Where it stands**
It's in the pilot stage: I've set up 20 organizations, and people at about 10 of them have signed in.

---
