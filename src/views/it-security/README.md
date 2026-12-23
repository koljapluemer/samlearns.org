# IT security

One endless queue of short exercises: cloze cards, rated by the learner, and calculations with three answers, made up on the spot and small enough for the head. The first chapter goes from protection goals through classical ciphers and modular arithmetic to breaking the affine cipher.

- `cards.mjs`: the cards, German and English side by side. Written for this view; lecture notes serve as a guide to the topics and are not copied.
- `generators.mjs`: the calculations. Each makes a question, its answer, two wrong answers from typical slips, and the way to the answer.
- `graph.mjs`: all exercises as one graph. `BLOCKED_BY` holds an exercise back until others are solid; `SUPPORTED_BY` only makes it easier to expect.
- `learner.mjs`: replays the learning events over the graph, estimates the chance that each exercise will work out, and picks one near `TARGET` that is new, unfinished or due.
- `text.mjs`: the markup for blanks and superscripts.

## Feedback on difficulty

The button at the top right keeps notes on the exercise in view and downloads them with the learning data as JSON:

- `notes`: the text, with the exercise as it was shown and the `expected` chance of success.
- `events`: every answer with `expected`, the time taken in ms, and for calculations the question, its options and the one chosen.
- `exercises` and `edges`: the graph, with where each exercise stands.

To act on it, compare `expected` with the results per exercise, then change `difficulty` (1 to 5), an edge, or the range of numbers in a generator. Everything about the learner is worked out from the events, so changes apply to past practice too.

## Adding exercises

Add the card or generator, then its edges. Ids are what the history is stored under, so never rename one. `scripts/it-security.test.mjs` makes thousands of questions and checks them, and has simulated learners walk the graph.
