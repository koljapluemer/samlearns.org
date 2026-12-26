// FSRS reviews shared by spaced-repetition views, imported
// as `theadoc/srs`. They replay learning events through `review` on every load,
// so a change here changes every learner's schedule everywhere.
// src/lib/srs/replay.test.mjs pins the results on fixed histories.

import { createEmptyCard, fsrs, Rating, State } from 'ts-fsrs';

/** @typedef {import('ts-fsrs').Card} Card */
/** @typedef {-2 | -1 | 1 | 2} Score */

const scheduler = fsrs();

/** A learning event's score as an FSRS rating: -2 again, -1 hard, 1 good, 2 easy. */
/** @type {Map<number, import('ts-fsrs').Grade>} */
const RATINGS = new Map([[-2, Rating.Again], [-1, Rating.Hard], [1, Rating.Good], [2, Rating.Easy]]);

/**
 * Reviews the card under `key` with a learning event's score at `date`,
 * starting a new card if there is none.
 * @template K
 * @param {Map<K, Card>} cards
 * @param {K} key
 * @param {Date} date
 * @param {Score} score
 */
export function review(cards, key, date, score) {
  const rating = RATINGS.get(score);
  if (rating === undefined) throw new RangeError(`Not a learning event score: ${score}`);
  cards.set(key, scheduler.next(cards.get(key) ?? createEmptyCard(date), date, rating).card);
}

/** Whether a card exists and is due. @param {Card | undefined} card @param {Date} now */
export const isDue = (card, now) => Boolean(card && card.due.getTime() <= now.getTime());

/**
 * Whether a card has left learning and relearning: it was answered well
 * enough to be scheduled days ahead, and is in review.
 * @param {Card | undefined} card
 * @returns {card is Card}
 */
export const isGraduated = card => card !== undefined && card.state === State.Review;

/** The probability of recall now. @param {Card} card @param {Date} now */
export const retrievability = (card, now) => scheduler.get_retrievability(card, now, false);
