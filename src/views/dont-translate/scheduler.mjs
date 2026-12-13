import { isDue, review } from 'theadoc/srs';

/**
 * `id` names the picture; `words` are the lemmas the text stands for, where a signal namespace has them.
 * @typedef {{ id: string, text: string, words?: string[] }} Item
 */
/** From the word to its picture, or from the picture to its word. @typedef {'w2i' | 'i2w'} Direction */
/** A new card is memorized before it is rated. @typedef {{ item: Item, direction: Direction, isNew: boolean }} Draw */
/** @typedef {Pick<import('theadoc').LearningEvent, 'at' | 'data' | 'score'>} Event */
/**
 * The cards of one dataset, by `cardKey`: those memorized, and the schedule of those rated since.
 * @typedef {{ memorized: Set<string>, cards: Map<string, import('theadoc/srs').Card> }} Progress
 */

/** How often an unseen card comes up although others are due. */
const UNSEEN_PREFERENCE = 0.1;

/** @param {string} id @param {Direction} direction */
export const cardKey = (id, direction) => `${id}:${direction}`;

/**
 * Replays the events of one dataset. One without a score memorized a card, one with a score rated it.
 * @param {Event[]} events @param {string} dataset
 */
export function replay(events, dataset) {
  /** @type {Progress} */
  const progress = { memorized: new Set(), cards: new Map() };
  for (const { at, data, score } of events) {
    if (data?.dataset !== dataset || typeof data.picture !== 'string') continue;
    if (data.direction !== 'w2i' && data.direction !== 'i2w') continue;
    const key = cardKey(data.picture, data.direction);
    progress.memorized.add(key);
    if (score !== undefined) review(progress.cards, key, new Date(at), /** @type {import('theadoc/srs').Score} */ (score));
  }
  return progress;
}

/**
 * The next card, or undefined when nothing is due or unseen. A picture's word is asked for
 * only once the word itself has been rated and is not due.
 * @param {Item[]} items @param {Progress} progress
 * @param {{ id: string, isNew: boolean } | undefined} last the card just practised; its picture does not repeat
 * @returns {Draw | undefined}
 */
export function draw(items, { memorized, cards }, last, now = new Date(), random = Math.random) {
  /** @type {Draw[]} */
  const unseen = [];
  /** @type {Draw[]} */
  const due = [];
  for (const item of items) {
    if (item.id === last?.id) continue;
    const word = cards.get(cardKey(item.id, 'w2i'));
    /** @type {Direction} */
    const direction = word && !isDue(word, now) ? 'i2w' : 'w2i';
    const key = cardKey(item.id, direction);
    if (!memorized.has(key)) unseen.push({ item, direction, isNew: true });
    else if (!cards.has(key) || isDue(cards.get(key), now)) due.push({ item, direction, isNew: false });
  }
  const preferUnseen = !last?.isNew && random() < UNSEEN_PREFERENCE;
  const pool = due.length && !(preferUnseen && unseen.length) ? due : unseen;
  return pool[Math.floor(random() * pool.length)];
}
