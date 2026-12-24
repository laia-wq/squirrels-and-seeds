# Portfolio notes (private, not for publishing)

The public text is docs/portfolio-writeup.md. It is true as of Dec 23 2026.

## Update once they're true

**Photo and voice entry** is in the public text, worded as "in testing" and "designed to use," because the Spark isn't
running yet and no results have been measured. Once the Spark works, it works in the app, and you've run `npm run photos`
and `npm run speak` in tools/photo-prototype:
- Delete "(in testing)" from the bullet.
- Change "is designed to use" to "uses" and name the model and the DGX Spark.
- Add one measured sentence, real results only: "It suggested the right item on the first try [X]% of the time across
  [N] test photos."
- If you end up using a hosted model instead of the Spark, delete the DGX Spark sentence.
- To put a number on the savings, run the same photo test on a hosted model (`npm run photos -- --model claude-haiku-5-5`,
  needs a Console sign-in with a few dollars of credit). It prints the cost per entry. Then you can write "a hosted model
  would cost about $X per entry, or $Y a month at Z entries a day." Only use a figure from a real run.

**After the Jan 7 meeting:** "I presented it to a regional meeting of Wellington-Dufferin food banks."

## Numbers to refresh on the day you publish
- Organizations set up (20) and organizations with sign-ins (about 10): re-run docs/usage-report.sql.
- Real entries are still tiny (Food4Kids only), so the text doesn't claim usage. Keep it that way. Don't write "used by."

## Claims I couldn't fully confirm
- "Load-tested with 90,000 stock movements": docs/scale-benchmark.sql does this, but I don't have a result on record.
  Re-run it or delete the claim.
- "20 organizations": the database count includes demo organizations I built for each conversation.

## Be able to explain (2 minutes each)
1. Why a ledger instead of editable counts?
2. How does row-level security keep one organization from seeing another's data?
3. Why emailed codes instead of magic links?
4. How does barcode scanning work? (native detector, WebAssembly fallback, code linked on first scan)
5. How do low-stock alerts run? (hourly Postgres job, email through Resend, key in Vault)
6. What would you do differently? What isn't done? (formal privacy review, front-end tests)
7. If photo and voice are added: which model, how does the app reach it, what happens when it's wrong, how did you
   measure accuracy, and why local instead of a hosted API?

## Before publishing
- Get each organization's OK before naming it. The public text names Reception House, Kinbridge and Food4Kids, so ask them.
- Use screenshots from the public example organization only (made-up data).
