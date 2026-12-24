# Photo and spoken-entry accuracy test

Throwaway harness. Not part of the app build and not connected to Supabase or any real organization's data.

## Free option: a local model on the DGX Spark

1. Copy `spark-setup.sh` to the Spark and run `bash spark-setup.sh` there (installs Ollama and downloads two vision models).
2. On this PC, open a terminal and keep this running (replace the user and address):
   `ssh -N -L 11434:localhost:11434 YOUR_USER@SPARK_ADDRESS`
3. In another terminal, from this folder:
   `npm run speak -- --model qwen3.8:27b`
   `npm run photos -- --model qwen3.8:27b`
   and to compare: `--model qwen4:35b-a3b`

The model tags come from Ollama's library page and haven't been tested here. Ollama listens only on the Spark itself; the SSH tunnel is the only way in.

## Claude API option: one-time sign-in

```
ant auth login
```

(or set `ANTHROPIC_API_KEY`). Requires a Claude Console account, billed per use.

## Spoken sentences (no camera needed)

```
npm run speak
npm run speak -- --model claude-haiku-5-5
```

Edit `sentences.sample.json` to add your own phrasing. `expected` is the right answer; `item_id: null` means "should ask", `NEW` means "not in the catalog".

## Photos

1. Put photos in `photos/`, named after the catalog id: `corn__01.jpg`, `corn__02.jpg`, `tuna__01.jpg`. Use `NEW__01.jpg` for something not in `catalog.sample.json`.
2. Take 3+ photos per item at different angles and in kitchen-quality lighting, like a volunteer at a receiving table.
3. Run:

```
npm run photos -- --dry
npm run photos
npm run photos -- --model claude-haiku-5-5
```

To test against a real catalog, export a demo org's items into a JSON file shaped like `catalog.sample.json` and pass `--catalog yourfile.json`. Do not use a real organization's data.

## What to read in the results

- First suggestion right: how often one tap is enough.
- Top 3: how often the right item is at least offered.
- Confidently wrong: a high-confidence wrong answer is the dangerous kind (silent miscount). This should be near 0, or the app must always confirm.
- Cost per photo: compare models. A cheaper model that holds accuracy is the one to ship.
