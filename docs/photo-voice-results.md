# Photo and voice entry: measured results

Run on 2026-12-26 with `scripts/test-suggest.mjs`, which calls the same code the app's server function uses (`supabase/functions/_shared/suggest-core.ts`). Model: `qwen3.8:27b` on the DGX Spark, reached from a laptop over an SSH tunnel. Cost per request: $0.

These are small tests by one person. Do not quote them as an accuracy rate.

## Typed sentences

51 made-up sentences against a 93-item list (`tools/photo-prototype/sentences.hard.json`).

- Whole sentence right: 50 of 51 (98%)
- Lines right: 88 of 89
- Failed requests: 0. Median time 4.4 s.
- The miss: "12 chickpeas and 12 lentils" came back as canned lentils.

The earlier prototype run scored 49 of 51 on the same sentences. The difference is one sentence, so treat them as equal.

## Photos

48 photos taken at home (`tools/photo-prototype/photos`): 14 of five items that are on the list, 34 of things that are not (books, clothes, toys).

- Right item suggested first: 11 of 14
- Confidently wrong: 0 of 14
- Not-on-the-list photos flagged as such: 34 of 34
- Failed requests: 0. Median time 6.5 s.
- The misses: all three deodorant photos. The label was read correctly but the item was reported as not on the list. A volunteer would see "not on your list" and pick it by hand.

The 34 non-food photos are easy to tell apart from food, so that 34 of 34 says little. Look-alike items (diced and crushed tomatoes, two kinds of pasta) and best-before dates were not tested; no photo had a readable date.

## Spoken sentences (browser speech to text)

Read aloud by one person on a laptop microphone in Edge, 50 sentences: about 64% of whole sentences right, 68 of 89 lines. Most misses were the browser mishearing (for example "Floor" for flour), and the model usually asked rather than guessed. This is speech recognition error, not the model. A phone microphone has not been tried.

## qwen4:35b-a3b

Same photos: 13 of 14, 0 confidently wrong, 34 of 34 flagged, median 2.8 s. On typed sentences it was about twice as fast but failed on roughly 1 request in 20 with an Ollama "token repeat" error. Chosen model for now: `qwen3.8:27b`, because it had no failed requests. Revisit with nonprofits' own photos.
