# Currency conversion

Estimate an amount in another currency in your head: a price abroad in the currency you think in, or the other way round. Ported from sam-learns' Currency conversion practice, where the rate was typed in by hand.

- `model.mjs`: everything without the page. Amounts to convert, reading what was typed, grading, the level of a direction, the lean of recent answers, the rule of thumb.
- `rates.mjs`: what one euro buys in 155 currencies on one day, written by `node scripts/data/currency-conversion/rates.mjs`. Run it now and then; nothing depends on its date.
- `activity.*`: the question on a pane of glass. Behind it, the last 60 answers with this pair from left to right: on the line when exact, above when too high, below when too low. It is decoration, hidden from screen readers; the scale in the feedback says the same about one answer.

## Exchange rates

Rates come from [Frankfurter](https://frankfurter.dev), which collects the reference rates central banks publish each working day. It is free, needs no key and allows requests from any page. The view asks it for all rates at once (`/v2/rates?base=EUR`), at most every twelve hours, and keeps the answer in its preferences. Every pair is derived from the euro rates. The request says nothing about the learner or the pair; like any request, it shows Frankfurter (behind Cloudflare) the browser's address.

Without an answer (offline, a copied file, the service gone or changed) the view uses the last rates it got, else the ones it carries, and says in the settings from which day they are. Only currencies in `rates.mjs` are offered, so the service's cryptocurrencies and metals stay out.

A learner can set their own rate for a pair instead, such as the one an exchange office offers.

## Practice

- **An answer is graded by how close it is**: within 3% of the exact value scores 2, within 10% scores 1, within 25% scores -1, else -2. An answer with the right digits at the wrong size (ten times too much) is named as that.
- **Amounts are sized by what they are worth**, not by their digits: everyday amounts are worth 1 to 200 euros, large ones 200 to 20 000, in whatever currency. So lira come in hundreds and thousands, dinars in units.
- **Amounts get harder to round**, for each direction of each pair on its own: one significant digit, then two, then three as on a price tag. Four close answers out of five at a level lead to the next; three misses out of four lead back. The level is replayed from the events, which keep `from`, `to`, `amount`, `rate`, `guess`, `level` and `peeked`.
- **The rate is the learner's to remember.** It shows with each question until three answers in a row with the pair are close, then no longer. It can be looked up, which the event keeps as `peeked` and which counts neither way, and it comes with every answer. Two misses in a row without it bring it back. The settings can show it always.
- **Both directions** come by chance, never four times the same in a row. The settings can keep to one.
- **The rule of thumb** shown with each answer is the simplest number within 3% of the rate: one digit, a half step such as 1.5 or 55, or two digits.

## Decisions

- **Rates are not a dataset.** They are 4 kB, belong to this view alone, and are replaced at run time, which a pack pinned by its hash cannot be.
- **No currency signal.** Events are about the view's topics only. A `currency` namespace would have no reader; add one when a view about countries wants to know which currencies someone handles.
- **The rate of a question is kept in its event**, so earlier answers are judged by the rate they were given, whatever the rate is now.
