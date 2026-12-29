# Photo and voice entry: how it is built and how to switch it on

Status: built and tested against the Spark from a laptop. **Not deployed.** It stays hidden in the app until the steps below are done.

## What it does

On the Receive screen, "Photo or voice" opens a panel:

- **Take a photo:** the volunteer photographs one item. The app suggests which item on the organization's list it is, and the volunteer types how many.
- **Say or type it:** "twelve cans of corn and two boxes of cereal" becomes lines to check. The browser's speech service turns the voice into text; only the text goes to our server.

Every suggestion is shown first. The volunteer can change the item, must confirm the amount, and presses "Add to the donation". Saving then goes through the same screen and checks as typed entry. Nothing is saved by the model. Typing and barcode scanning are unchanged and always available.

It does not read best-before dates (0 of 48 photos in the test showed a readable date), and it does not count items in a photo.

## How the pieces fit

```
browser  ->  Supabase Edge Function "suggest-entry"  ->  gateway  ->  Ollama on the Spark
 (app)       checks sign-in, reads the item list          (adds a      (the model)
                                                           secret)
```

- `src/components/SuggestEntry.tsx` and `src/lib/suggest.ts`: the screen and the call.
- `supabase/functions/suggest-entry/index.ts`: checks the person is signed in, reads the organization's items with that person's own permissions (so nobody can ask about another organization's items), asks the model, returns suggestions. If the model is off or slow it returns "unavailable" and the app says to type or scan.
- `supabase/functions/_shared/suggest-core.ts`: the prompts and answer checking. An item id the model makes up is never accepted.
- `scripts/test-suggest.mjs`: measures that code against the model with the test sentences and photos.

The model is one setting (`SPARK_MODEL`). Changing models means changing that value and re-running the test script.

## Before switching it on (the decisions and steps that are yours)

1. **The Spark's owner agrees.** The Spark is on another person's Tailscale account. Photos and sentences from real organizations would pass through it, so the owner needs to be comfortable with that and with it running all the time.
2. **A way in from the internet, with a secret.** Supabase cannot reach a computer on a private Tailscale network. Ollama has no password of its own, so it must never be opened directly. The plan is a Cloudflare Tunnel with Cloudflare Access (a service token), passing through only `/api/chat`. Step by step, with who does what and how to check it is locked: `docs/spark-gateway-setup.md`. (The Spark's owner has agreed to this.)
3. **Secrets in Supabase** (you type these in your own terminal; never paste them in chat):
   ```
   npx supabase secrets set SPARK_URL=https://your-gateway-address
   npx supabase secrets set SPARK_MODEL=qwen3.8:27b
   npx supabase secrets set SPARK_HEADERS='{"Authorization":"Bearer THE_SECRET"}'
   ```
4. **Deploy the function** (after `npx supabase login`):
   ```
   npx supabase functions deploy suggest-entry
   ```
5. **Turn the button on:** set `VITE_ENTRY_SUGGEST=1` in the Cloudflare Pages environment variables and redeploy. Without it the button does not appear.
6. **Microphone:** `public/_headers` now allows the microphone for this site only (`microphone=(self)`). It was blocked before.

To switch it off again: remove `VITE_ENTRY_SUGGEST` and redeploy (button disappears), or unset `SPARK_URL` (the app says it is unavailable).

## Privacy

- Photos and typed or spoken sentences go from the app to our function and on to the Spark. They are not stored by the function.
- The organization's item names (not donors, not quantities on hand) are sent with each request so the model can match against them. A donor's name is sent only if the person says or types it in the sentence; it is matched to the donor list in the browser, and the list itself is never sent.
- Giving out uses the same window. Only items, amounts and a short reference for who got it (initials or a case number) are kept. The window tells people not to say names, and the server drops anything that reads as a name, but a name said out loud is still part of the sentence that reaches the AI server before that.
- Speech to text is done by the browser's own service (Google in Chrome, Microsoft in Edge, Apple in Safari), which receives the audio. Tell pilot organizations this.
- Cloudflare carries the photos and sentences in transit to the Spark.
- The app itself now says the speech-service and Cloudflare points in the "Photo or voice" window (src/components/SuggestEntry.tsx). The same points are on the public page at `/privacy` (src/screens/Privacy.tsx), linked from a small "Privacy" line at the bottom of the home page. If the wording changes, change it in both places.

Paragraph for the notice:

> Photo or voice entry (optional). When you use it, a photo of an item, or a sentence you type or say, is sent to our own AI server to suggest which items came in, and the details you mention (for example who gave it, a best-before date, a shelf). If you say or type a donor's name in the sentence, that name goes with it; donor contact details, your donor list and stock counts are never sent. The server is reached through Cloudflare, which carries the data in transit. The app does not save the photo or the sentence. Along with it we send the names of your organization's items, so the suggestion can match them. If you say the sentence, your browser's own speech service (Google in Chrome, Microsoft in Edge, Apple in Safari) receives the audio and turns it into text first; only the text is sent on to us. You always check the suggestion before anything is added.

## Measured so far

On `qwen3.8:27b` through this code, from a laptop over an SSH tunnel; see `docs/photo-voice-results.md`. These are small tests by one person: do not present them as an accuracy rate.

## Not done yet

- Receive screen only. Giving out and counting do not have it.
- Not tried on a phone's camera and microphone in the real app.
- No fallback model if the Spark is off. The app falls back to typing and scanning.
- Nonprofit-supplied photos (asked for by email) should be added to the test set before choosing between models for good.
