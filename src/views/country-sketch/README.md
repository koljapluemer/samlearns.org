# Country Sketch

Draw countries on a blank canvas, then compare the whole sketch with the real map.

- `activity.js` holds the view's state: the sketch, undo, the selected country, saving, and what the sidebar says.
- `model.mjs` is the sketch as plain data. Curves and shapes are lists of point IDs, so a border between two countries exists once. A stroke's ends attach to curves nearby. The area it encloses is found by walking around both sides of it in the network of all curves.
- `curve.mjs` turns strokes into a few points with a smooth Bézier curve through them.
- `stage.mjs` is the SVG that pans and zooms, `editor.mjs` draws and edits on it, `result.mjs` is the end screen.
- `compare.mjs` fits the sketch to the map, tells which drawn outline is which part of a country, scores, and pairs outlines for the morph.

Things to know before changing it:

- While the selected country still has shapes to draw, only its own points can be edited. Other curves are there to attach to, and "start drawing here" must not become "move this point".
- The fit moves and scales the sketch but never turns it. Countries far from their place lose their say in it, so one misplaced country does not spoil the others.
- Russia is compared only west of the Urals, the `limit` line in the dataset. The learner may stop there or draw all of it: the sketch is cut at that line once the other countries have shown where it is. The rest of Russia stays grey on the end screen.
- The map's projection turns countries far from Central Europe. Their shape may also match the outline on a map centred on the country itself. Place and size are always judged on the map.
- Finishing records one learning event per drawn country, once per sketch: after that the learner has seen the answer.

The data comes from `scripts/data/country-shapes-data.mjs`. Another continent needs a dataset of the kind `country-shapes` with the same file layout, added to the `map` slot in `view.yml`.
