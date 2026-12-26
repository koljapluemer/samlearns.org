# IT security

One endless queue of short exercises: cloze cards, rated by the learner, and calculations with three answers, made up on the spot and small enough for the head. The first chapter goes from protection goals through classical ciphers and modular arithmetic to breaking the affine cipher.

The content is the `it-security-deck` dataset (`src/datasets/it-security-deck/files/`), not this folder:

- `cards.json`: the cards, English and German side by side. Written for this view; lecture notes serve as a guide to the topics and are not copied.
- `explanations.json`: what a calculation is about and how to do it, with an example. Shown once before its first question and on offer from then on; some cards have one too, offered once revealed.
- `graph.json`: which exercises block which (`blocks`: held back until the others are solid) and which support which (`supports`: only makes it easier to expect).

The code:

- `generators.mjs`: the calculations. Each makes a question, its answer, two wrong answers from typical slips, and the way to the answer.
- `graph.mjs`: builds one graph from the deck's cards and edges and the calculations.
- `learner.mjs`: replays the learning events over the graph, estimates the chance that each exercise will work out, and picks one near `TARGET` that is new, unfinished or due.
- `text.mjs`: the markup for blanks and formulas, which KaTeX sets.

## What counts as understood

Every calculation is a type of exercise with fresh numbers each time. Two right answers in a row show that the type is understood: it then rests, for days at first, and opens what builds on it. After a recent mistake it takes three in a row, or four of the last five.

A card is expected to be harder the first time, when it may ask for a term never met before. Failing one counts only half, since the answer is shown right after. Both come from the first learning data, where new cards worked out half the time and repeated ones always.

## Feedback on difficulty

The button at the top right keeps notes on the exercise in view and downloads them with the learning data as JSON:

- `notes`: the text, with the exercise as it was shown and the `expected` chance of success.
- `events`: every answer with `expected`, the time taken in ms, and for calculations the question, its options and the one chosen.
- `exercises` and `edges`: the graph, with where each exercise stands.

To act on it, compare `expected` with the results per exercise, then change `difficulty` (1 to 5), an edge, or the range of numbers in a generator. Everything about the learner is worked out from the events, so changes apply to past practice too.

## Adding exercises

Add the card to `cards.json` or the generator to `generators.mjs`, with an explanation in `explanations.json` for a generator, then its edges in `graph.json`. A card may only use terms and symbols that it explains or that a card blocking it introduces. Ids are what the history is stored under, so never rename one. `src/views/it-security/it-security.test.mjs` makes thousands of questions and checks them, and has simulated learners walk the graph.
