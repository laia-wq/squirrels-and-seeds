# Test guide: what to say and what to photograph

Everything here stays on your computer and the Spark. Nothing touches the app or any database.
(The one exception: the browser's speech recognition sends your audio to Microsoft in Edge or Google in Chrome, so only read the made-up sentences.)

## Part 1: read sentences aloud (about 15 minutes)

1. Make sure the tunnel to the Spark is running (only needed later, when I run the model on the results).
2. Open `record.html` in Edge or Chrome (double-click it, or drag it into a browser window). Allow the microphone when asked.
3. Sit somewhere reasonably quiet, but not a perfect studio. A normal room is the point.
4. For each sentence: press **Start** (or the spacebar), **wait until the microphone icon turns bright green** (it can take a few seconds to wake up; yellow means it's still starting), say the sentence in a normal voice, then press **Stop** (or the spacebar again). It keeps listening through pauses until you stop it. Then press **Next**.
   - Say the "uh" and "no wait, make that 12" parts as written, like a real volunteer would.
   - Don't repeat a sentence to get a better result. If Chrome mishears you, that is exactly what we want to measure. Use **Redo** only if you stumbled or something interrupted.
   - Press **Skip** only if you can't say it (the French one is set to French, so try it if you can).
5. When you finish, press **Download results**. The file is `sentences.spoken-v2.json` in your Downloads folder.
6. Tell me it's there. I copy it in and run: `node speak.mjs --model qwen3.8:27b --catalog catalog.large.json --sentences sentences.spoken-v2.json`

Progress saves in the browser, so you can stop and come back.

## Part 2: photos (about 30 minutes)

Use your phone. Name each file `ITEM__01.jpg`, `ITEM__02.jpg`, and so on, where `ITEM` is the id below. Put them all in `tools/photo-prototype/photos`.
Phone photos are usually fine; the test skips any over 5 MB, so if a file is huge, send it to yourself in a smaller size.

Take **3 photos of each item** (this is the minimum, more is better):

1. Straight on, label facing the camera, good light.
2. At an angle or on a shelf, on a counter or in a box next to other items, like at a receiving table.
3. Harder: dim light, partly turned so the label is half hidden, or from farther away.

### Items to photograph (pick what you can find; look-alikes are the point)

Pairs that look alike are the most useful, so try to find both of a pair.

| File prefix | What to photograph |
| --- | --- |
| `corn` | a can of corn |
| `tomatoes` | a can of diced tomatoes |
| `tomatoes-crushed` | a can of crushed tomatoes |
| `kidney-beans` | a can of kidney beans |
| `black-beans` | a can of black beans |
| `tuna` | a can of tuna |
| `tuna-pouch` | a pouch of tuna |
| `pasta-spaghetti` | a box of spaghetti |
| `pasta-penne` | a box of penne |
| `rice-white` | a bag of white rice |
| `rice-brown` | a bag of brown rice |
| `peanut-butter` | a jar of peanut butter |
| `cereal` | a box of cereal |
| `soup-tomato` | a can of tomato soup |
| `soup-chicken` | a can of chicken noodle soup |

If you can't find some, skip those pairs. Aim for at least 10 items.

### Things that are NOT in the list (the right answer is "not on the list")

Take 2 or 3 photos each of things like a jar of salsa, a bunch of bananas, a bottle of hot sauce. Name them `NEW__01.jpg`, `NEW__02.jpg`, and so on.

### Optional extras (these show real weak spots)

- A package with French and English text.
- An item with a best-before date printed on it, with the date in view (name it like the item). The test reports how many dates it could read.
- A dented or crumpled package.

### When you're done

Tell me. I run: `node identify.mjs --photos ./photos --catalog catalog.large.json --model qwen3.8:27b`
