# TPR board: reports topics, not words

TPR board reports a finished task only as its view topics
(`learn({ score, data })` in `src/views/tprboard/activity.js`). The
words the learner heard and acted on never reach the word namespaces, so
Sentence reading and Typing practice cannot prefer them, and the learner page
cannot list them.

## Evidence

- Tasks are sentences per task key, e.g. `"animal-bunny_eats_carrot":
  ["Con thỏ ăn cà rốt."]` in `src/datasets/tprboard-vie/files/tasks.json`.
  There are no lemmas or flemmas.
- TPR board languages are `arb, deu, fra, ita, tur, vie`. Word namespaces
  exist only for `vie`, `ita` and `arz` (doc/signals-graph.md), and `arb`
  (Modern Standard Arabic) is not `arz` (Egyptian Arabic).
- Each round's event keeps the task key and text index in its `data`
  (replayed by `src/views/tprboard/learner.ts`), not the words.

## Next steps

- Lemmatize the task sentences into flemmas with the same adapters as the
  Tatoeba pipeline (`scripts/data/tatoeba/adapters`: underthesea for `vie`, stanza
  for `ita`), in display form, and store them per task in the TPR datasets.
- Emit `<lang>-word:` refs for a task's flemmas, scored like the task, for
  the languages that have a word namespace. Declare them in `view.yml` and
  `refs` in the datasets.
- Alternatively, or as well, emit the board's objects (bunny, carrot) under a
  shared concept namespace such as `wikidata:`, so geography-style views and
  vocabulary views across languages could meet on the same things.
