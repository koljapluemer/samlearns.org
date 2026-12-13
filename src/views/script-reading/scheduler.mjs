import { isDue, review } from 'theadoc/srs';

/** @typedef {{id: string, text: string, letters: string[], audio: string, image?: string, imageCredit?: string}} Word */
/** @typedef {import('theadoc/srs').Card} Card */
/** @typedef {import('theadoc/srs').Score} Score */
/** @typedef {Pick<import('theadoc').LearningEvent, 'at' | 'data' | 'score'>} Event */
/**
 * What the learner's reviews of one dataset add up to. `evidence` holds, per letter,
 * whether each word it was credited or missed in last gave credit; `missed` holds the
 * letters whose most recent evidence is a miss.
 * @typedef {{
 *   cards: Map<string, Card>,
 *   scores: Map<string, number>,
 *   evidence: Map<string, Map<string, boolean>>,
 *   missed: Set<string>,
 * }} Progress
 */

/** Distinct words that must last have given credit before a letter is solid. */
const SOLID_WORDS = 3;

/**
 * Which letters a rating credits and which it counts as missed. A word read with its
 * picture, or not read well, credits nothing; untapped letters are never blamed.
 * @param {string[]} letters @param {number} score @param {boolean} hinted @param {string[]} tripped
 */
export function letterEvidence(letters, score, hinted, tripped) {
  const distinct = [...new Set(letters)];
  return {
    credited: score > 0 && !hinted ? distinct.filter(letter => !tripped.includes(letter)) : [],
    missed: distinct.filter(letter => tripped.includes(letter)),
  };
}

/** Whether a word was never rated or last rated below 0. @param {Progress} progress @param {string} id */
export const isStruggling = ({ scores }, id) => (scores.get(id) ?? -1) < 0;

/**
 * Replays the reviews of one dataset, the events with `data.word`.
 * @param {Event[]} events @param {Map<string, Word>} words @param {string} dataset
 */
export function replay(events, words, dataset) {
  /** @type {Progress} */
  const progress = { cards: new Map(), scores: new Map(), evidence: new Map(), missed: new Set() };
  for (const { at, data, score } of events) {
    if (data?.dataset !== dataset || typeof data.word !== 'string' || score === undefined) continue;
    const word = words.get(data.word);
    if (!word) continue;
    const date = new Date(at);
    const wasStruggling = isStruggling(progress, word.id);
    review(progress.cards, word.id, date, /** @type {Score} */ (score));
    progress.scores.set(word.id, score);
    // Due at once, to be seen soon with or without the picture.
    const card = progress.cards.get(word.id);
    if (card && wasStruggling !== isStruggling(progress, word.id)) card.due = date;

    const tripped = Array.isArray(data.tripped) ? /** @type {string[]} */ (data.tripped) : [];
    const { credited, missed } = letterEvidence(word.letters, score, data.hinted === true, tripped);
    for (const letter of [...credited, ...missed]) {
      const credit = !missed.includes(letter);
      const byWord = progress.evidence.get(letter) ?? new Map();
      progress.evidence.set(letter, byWord.set(word.id, credit));
      if (credit) progress.missed.delete(letter);
      else progress.missed.add(letter);
    }
  }
  return progress;
}

/**
 * The letters the learner reads reliably, credited in enough different words:
 * after some reviews a learner knows a single word by its shape.
 * @param {Map<string, Word>} words @param {Progress} progress
 */
export function solidLetters(words, { evidence, missed }) {
  /** @type {Map<string, number>} */
  const containing = new Map();
  for (const { letters } of words.values()) {
    for (const letter of new Set(letters)) containing.set(letter, (containing.get(letter) ?? 0) + 1);
  }
  return new Set([...containing].filter(([letter, count]) => {
    const credits = [...evidence.get(letter)?.values() ?? []].filter(Boolean).length;
    return !missed.has(letter) && credits >= Math.min(SOLID_WORDS, count);
  }).map(([letter]) => letter));
}

/**
 * The unseen words that introduce the fewest letters, but at least one; else all of them.
 * @param {Word[]} unseen @param {Set<string>} solid
 */
export function nextUnseen(unseen, solid) {
  const open = unseen.map(word => new Set(word.letters.filter(letter => !solid.has(letter))).size);
  const fewest = Math.min(...open.filter(count => count > 0));
  return fewest === Infinity ? unseen : unseen.filter((_, index) => open[index] === fewest);
}

/**
 * The next word, or undefined when nothing is due or unseen.
 * @param {Map<string, Word>} words @param {Progress} progress @param {string | undefined} last
 */
export function draw(words, progress, last, now = new Date(), random = Math.random) {
  const candidates = [...words.values()].filter(word => word.id !== last);
  const due = candidates.filter(word => isDue(progress.cards.get(word.id), now));
  const unseen = candidates.filter(word => !progress.cards.has(word.id));
  const preferDue = random() < 0.7;
  const pool = due.length && (preferDue || !unseen.length)
    ? due
    : nextUnseen(unseen, solidLetters(words, progress));
  /** @type {Word | undefined} */
  const word = pool[Math.floor(random() * pool.length)];
  return word;
}
