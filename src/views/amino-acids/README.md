# Amino Acids

The 20 amino acids in one mixed, endless session with spaced repetition. A card is one facet of one amino acid (`Leu/code1`), a fact (`fact/gaba`) or a set (`set/bcaa`).

- `data.mjs` holds the amino acids, facts and sets. All text is in `messages/`.
- `structure.mjs` builds a molecule from its layout and draws it as SVG, turned or mirrored with upright labels.
- `scheduler.mjs` replays the view's events and picks what comes next: an introduction, a question, or a round over several due cards.
- `questions.mjs` turns a card into a question, with its wrong options, and reads typed answers.
- `activity.js` shows it and records the events.
- `motion.mjs` animates changes of layout. Anything that adds, removes or moves content in `#stage` goes through `morph` (or `reveal`, after an answer).

Things to know before changing it:

- The order new cards open in, and what counts as settled, change every learner's schedule. `src/views/amino-acids/amino-acids.test.mjs` pins them. It also checks every drawing against a reference SMILES and the data against a separate table.
- Structures are the neutral form, not the zwitterion. Side-chain classes follow Lehninger. Histidine is the tautomer with the hydrogen on the nitrogen next to the side chain.
- A wrong answer scores -2, so it counts as a lapse. A right one scores 1, or 2 if it was fast and not the card's first. Rounds have no time bonus.
- Essentiality has two or three groups, a setting. Events about it carry the `scheme`; an answer counts under the other scheme only where the right answer is the same.
- Event `data`: `intro` (an amino acid shown for the first time), or `card`, `exercise`, and `picked` after a wrong answer, plus `shows` and `wants` for single questions.
