// The learner model for number words. What is scheduled is not numbers but the
// parts they are built from: words, other forms of words, and the rules that
// join them. So whoever knows 30, 4 and how to join them knows 34, seen or not.
// Nothing here depends on the language; the data comes from scripts/data/number-words/.
//
// Events keep only the raw answer. What it says about which part is worked
// out in `replay`, so that this can change and old histories still count.
import { State } from 'ts-fsrs';
import { isDue, retrievability, review } from 'theadoc/srs';

/** A word, another form of a word, or a rule. `like` names a part it resembles. @typedef {{ id: string, text: string, value?: number, like?: string, rule?: true, hint?: string }} Part */
/** @typedef {{ part: string, text: string }} Token */
/** `tokens` in spoken order; `also` holds other accepted forms. @typedef {{ n: number, text: string, tokens: Token[], rule?: string, also?: { text: string, tokens: Token[] }[], hint?: string }} Entry */
/** @typedef {{ parts: Part[], numbers: Entry[] }} NumberWords */
/** @typedef {import('theadoc/srs').Card} Card */
/** @typedef {import('theadoc/srs').Score} Score */
/** `read` and `hear`: from the written or spoken word to the digits. `say`: from the digits to the word. @typedef {'read' | 'hear' | 'say'} Task */
/** The number typed, the tiles laid in order, or null for "don't know". @typedef {number | Token[] | null} Answer */
/** `data` is `{ dataset, task, n, answer, fast }`. @typedef {{ at: number | string, data?: Record<string, any> }} Event */
/** @typedef {{ parts: Map<string, Part>, numbers: Map<number, Entry>, partsOf: Map<number, string[]>, withPart: Map<string, number[]> }} Deck */
/**
 * Cards are keyed `task/part`, or `task/=n` for a number that has its own.
 * `proof` holds, per rule card, the numbers it worked on at first sight, and
 * `strikes` the last misses in a row of numbers with known parts.
 * @typedef {{ cards: Map<string, Card>, seen: Set<string>, proof: Map<string, Set<number>>, strikes: Map<string, number> }} Progress
 */
/** @typedef {{ task: Task, n: number, fresh: string[] }} Choice `fresh`: parts to introduce first */

export const TASKS = /** @type {const} */ (['read', 'hear', 'say']);
const DAY = 24 * 3600 * 1000;
/** Numbers a rule must work on at first sight before it counts as learned. */
const PROOF = 3;
/** Misses in a row of a number with known parts until it gets its own card. */
const STRIKES = 2;
/** A part this likely to be recalled is known. */
export const KNOWN = 0.8;
/** The most a part still being learned counts for. */
const LEARNING = 0.6;
/** Parts being learned at once, and how many are taken in the data's order before their use decides. */
const MAX_UNSETTLED = 6;
const WARM_UP = 5;
/** Hearing and building follow reading: each comes first while it has met less than this share of the parts read. */
const FOLLOW = 0.5;

/** @param {NumberWords} data @returns {Deck} */
export function deckOf({ parts, numbers }) {
  /** @type {Deck} */
  const deck = { parts: new Map(parts.map(part => [part.id, part])), numbers: new Map(), partsOf: new Map(), withPart: new Map(parts.map(({ id }) => [id, []])) };
  for (const entry of numbers) {
    const ids = [...new Set([...entry.tokens.map(token => token.part), ...entry.rule ? [entry.rule] : []])];
    deck.numbers.set(entry.n, entry);
    deck.partsOf.set(entry.n, ids);
    for (const id of ids) deck.withPart.get(id)?.push(entry.n);
  }
  return deck;
}

const sameTokens = (/** @type {Token[]} */ a, /** @type {Token[]} */ b) =>
  a.length === b.length && a.every(({ part, text }, i) => part === b[i].part && text === b[i].text);

/** Whether an answer is right. @param {Deck} deck @param {number} n @param {Answer} answer */
export function isRight(deck, n, answer) {
  const entry = deck.numbers.get(n);
  if (!entry || answer === null) return false;
  return Array.isArray(answer) ? [entry, ...entry.also ?? []].some(({ tokens }) => sameTokens(tokens, answer)) : answer === n;
}

/**
 * Which parts of a number an answer shows known or missed. Parts it says
 * nothing about are in neither; both are empty when it was wrong in a way
 * that names no part.
 * @param {Deck} deck @param {number} n @param {Answer} answer
 */
export function evidence(deck, n, answer) {
  const entry = deck.numbers.get(n);
  const ids = deck.partsOf.get(n) ?? [];
  /** @type {{ known: string[], missed: string[] }} */
  const none = { known: [], missed: [] };
  if (!entry || answer === null) return none;
  if (isRight(deck, n, answer)) {
    const said = Array.isArray(answer) ? entry.also?.find(({ tokens }) => sameTokens(tokens, answer)) : undefined;
    return { known: said ? [...new Set([...said.tokens.map(({ part }) => part), ...entry.rule ? [entry.rule] : []])] : ids, missed: [] };
  }
  const words = ids.filter(id => id !== entry.rule);
  if (Array.isArray(answer)) {
    const laid = new Set(answer.map(({ part }) => part));
    const known = words.filter(id => laid.has(id));
    const missed = words.filter(id => !laid.has(id));
    // The right words in the wrong order or form, or without the joining word.
    if (entry.rule && !missed.length) missed.push(entry.rule);
    return { known, missed };
  }
  const other = deck.numbers.get(answer);
  if (!other) return none;
  // 43 for 34: the words were there, but not which comes first.
  if (entry.rule && n > 9 && answer === (n % 10) * 10 + Math.floor(n / 10)) return { known: [], missed: [entry.rule] };
  // Values, not parts: who types 5 for Vietnamese "lăm" has understood it.
  const values = new Set(other.tokens.map(({ part }) => deck.parts.get(part)?.value).filter(value => value !== undefined));
  const known = words.filter(id => values.has(deck.parts.get(id)?.value ?? NaN));
  const missed = words.filter(id => !known.includes(id));
  if (entry.rule) {
    if (other.rule === entry.rule) known.push(entry.rule);
    else if (!missed.length) missed.push(entry.rule);
  }
  return { known, missed };
}

/** Whether a part is past its first steps; a rule must also have worked on new numbers. @param {Deck} deck @param {Progress} progress @param {Task} task @param {string} id */
export function isSettled(deck, { cards, proof }, task, id) {
  const key = `${task}/${id}`;
  if (cards.get(key)?.state !== State.Review) return false;
  return !deck.parts.get(id)?.rule || (proof.get(key)?.size ?? 0) >= Math.min(PROOF, deck.withPart.get(id)?.length ?? 0);
}

/** The probability that a part is known now. @param {Deck} deck @param {Progress} progress @param {Task} task @param {string} id @param {Date} now @returns {number} */
export function partKnown(deck, progress, task, id, now) {
  const card = progress.cards.get(`${task}/${id}`);
  if (card) return isSettled(deck, progress, task, id) ? retrievability(card, now) : Math.min(LEARNING, retrievability(card, now));
  // A part never met is easier when it resembles a known one, or was read before it is heard or said.
  const like = deck.parts.get(id)?.like;
  return Math.max(0.1, like && progress.cards.has(`${task}/${like}`) ? 0.4 : 0, task !== 'read' && progress.cards.has(`read/${id}`) ? 0.3 : 0);
}

/** The probability that a number is known now, whether or not it was ever shown. @param {Deck} deck @param {Progress} progress @param {Task} task @param {number} n @param {Date} now */
export function numberKnown(deck, progress, task, n, now) {
  const own = progress.cards.get(`${task}/=${n}`);
  if (own) return own.state === State.Review ? retrievability(own, now) : Math.min(LEARNING, retrievability(own, now));
  return (deck.partsOf.get(n) ?? []).reduce((product, id) => product * partKnown(deck, progress, task, id, now), 1);
}

/** Replays the answers for one dataset. @param {Event[]} events oldest first @param {Deck} deck @param {string} dataset */
export function replay(events, deck, dataset) {
  /** @type {Progress} */
  const progress = { cards: new Map(), seen: new Set(), proof: new Map(), strikes: new Map() };
  const { cards, seen, proof, strikes } = progress;
  for (const { at, data } of events) {
    if (data?.dataset !== dataset || !TASKS.includes(data.task) || !deck.numbers.has(data.n) || data.answer === undefined) continue;
    const { n, answer } = data;
    const task = /** @type {Task} */ (data.task);
    const date = new Date(at);
    const own = `${task}/=${n}`;
    const right = isRight(deck, n, answer);
    const chances = (deck.partsOf.get(n) ?? []).map(id => ({ id, p: partKnown(deck, progress, task, id, date) }));
    /** @param {string} key @param {Score} score */
    const grade = (key, score) => {
      const card = cards.get(key);
      // 3 comes up in many numbers: repeats within a day of a review add nothing.
      const repeat = card?.state === State.Review && date.getTime() - (card.last_review?.getTime() ?? 0) < DAY;
      if (score < 0 || !repeat || isDue(card, date)) review(cards, key, date, score);
    };
    const good = data.fast === true ? 2 : 1;

    if (right) strikes.delete(own);
    else if (!cards.has(own) && chances.length > 1 && chances.every(({ p }) => p >= KNOWN)) strikes.set(own, (strikes.get(own) ?? 0) + 1);
    // Known parts, and yet missed again: the number is an exception for this learner.
    if (cards.has(own) || (strikes.get(own) ?? 0) >= STRIKES) {
      grade(own, right ? good : -2);
      if (!right) { seen.add(`${task}/${n}`); continue; }
    }

    const { known, missed } = evidence(deck, n, answer);
    // Wrong without a trace: the least known part is the likeliest reason. With
    // all parts known it may be a slip; `next` asks again, and a second miss counts.
    if (!right && !missed.length && !strikes.has(own)) missed.push(chances.reduce((low, chance) => chance.p < low.p ? chance : low).id);
    for (const id of known) {
      const key = `${task}/${id}`;
      grade(key, good);
      if (right && deck.parts.get(id)?.rule && !seen.has(`${task}/${n}`)) proof.set(key, (proof.get(key) ?? new Set()).add(n));
    }
    for (const id of missed) grade(`${task}/${id}`, -2);
    seen.add(`${task}/${n}`);
  }
  return progress;
}

/** Whether something is due, may have been a slip, or was never met. @param {Deck} deck @param {Progress} progress @param {Task} task @param {Date} now */
export function isWaiting(deck, { cards, strikes }, task, now) {
  return [...deck.parts.keys()].some(id => !cards.has(`${task}/${id}`))
    || [...cards].some(([key, card]) => key.startsWith(`${task}/`) && isDue(card, now))
    || [...strikes.keys()].some(key => key.startsWith(`${task}/`));
}

/**
 * The next question. There always is one.
 * @param {Deck} deck @param {Progress} progress
 * @param {{ recent?: number[], tasks?: readonly Task[], now?: Date, random?: () => number }} [options] `recent`: numbers just asked, to leave out
 * @returns {Choice}
 */
export function next(deck, progress, { recent = [], tasks = TASKS, now = new Date(), random = Math.random } = {}) {
  const { cards, seen } = progress;
  const started = (/** @type {Task} */ task, /** @type {string} */ id) => cards.has(`${task}/${id}`);
  const freshOf = (/** @type {Task} */ task, /** @type {number} */ n) => (deck.partsOf.get(n) ?? []).filter(id => !started(task, id));

  /** The best number to practise a part with. @param {Task} task @param {string} id @returns {Choice | undefined} */
  function numberFor(task, id) {
    const options = (deck.withPart.get(id) ?? []).filter(n => !recent.includes(n) && freshOf(task, n).every(other => other === id));
    const scored = options.map(n => {
      const ids = deck.partsOf.get(n) ?? [];
      const others = ids.filter(other => other !== id);
      const known = others.reduce((product, other) => product * partKnown(deck, progress, task, other, now), 1);
      const due = others.filter(other => isDue(cards.get(`${task}/${other}`), now)).length;
      // Seen numbers may be remembered whole; new ones need the parts.
      return { n, score: 2 * known + 0.5 * due + (seen.has(`${task}/${n}`) ? 0 : 0.5) + 0.3 * random() };
    });
    if (!scored.length) return undefined;
    const { n } = scored.reduce((best, option) => option.score > best.score ? option : best);
    return { task, n, fresh: freshOf(task, n) };
  }

  // 1. A number that may have been a slip, then what is due, least likely recalled first.
  const mine = [...cards].flatMap(([key, card]) => {
    const [task, id] = /** @type {[Task, string]} */ (key.split('/'));
    return tasks.includes(task) ? [{ task, id, card, recall: retrievability(card, now) }] : [];
  }).sort((a, b) => a.recall - b.recall || a.card.due.getTime() - b.card.due.getTime());
  const choose = (/** @type {Task} */ task, /** @type {string} */ id) => {
    if (!id.startsWith('=')) return numberFor(task, id);
    const n = Number(id.slice(1));
    return recent.includes(n) ? undefined : { task, n, fresh: freshOf(task, n) };
  };
  for (const key of progress.strikes.keys()) {
    const [task, id] = /** @type {[Task, string]} */ (key.split('/'));
    const choice = tasks.includes(task) && !cards.has(key) ? choose(task, id) : undefined;
    if (choice) return choice;
  }
  for (const { task, id, card } of mine) {
    const choice = isDue(card, now) ? choose(task, id) : undefined;
    if (choice) return choice;
  }

  // 2. A rule that has not worked on enough new numbers yet.
  for (const { task, id, card } of mine) {
    if (!deck.parts.get(id)?.rule || card.state !== State.Review || isSettled(deck, progress, task, id)) continue;
    const choice = numberFor(task, id);
    if (choice && !seen.has(`${task}/${choice.n}`)) return choice;
  }

  // 3. A new part: the one that opens the most numbers.
  const unsettled = mine.filter(({ task, id, card }) => id.startsWith('=') ? card.state !== State.Review : !isSettled(deck, progress, task, id)).length;
  if (unsettled < MAX_UNSETTLED) {
    const count = (/** @type {Task} */ task) => mine.filter(card => card.task === task && !card.id.startsWith('=')).length;
    const reads = tasks.includes('read');
    const others = tasks.filter(task => task !== 'read').sort((a, b) => count(a) - count(b));
    const behind = reads ? others.filter(task => count(task) < FOLLOW * count('read')) : others;
    /** @type {Task[]} */
    const order = [...behind, ...reads ? /** @type {Task[]} */ (['read']) : [], ...others.filter(task => !behind.includes(task))];
    for (const task of order) {
      const open = [...deck.parts.values()].filter(({ id, like }) => !started(task, id) && (!like || started(task, like))
        && (task === 'read' || !reads || isSettled(deck, progress, 'read', id)));
      // A rule not met yet does not hold a number back: it is about to come.
      const opens = (/** @type {string} */ id) => (deck.withPart.get(id) ?? [])
        .filter(n => freshOf(task, n).every(other => other === id || deck.parts.get(other)?.rule)).length;
      const ranked = count(task) < WARM_UP ? open : open.map(part => ({ part, value: opens(part.id) })).sort((a, b) => b.value - a.value).map(({ part }) => part);
      for (const { id } of ranked) {
        const choice = numberFor(task, id);
        if (choice) return choice;
      }
    }
  }

  // 4. Ahead of time, what is least certain; and at worst the same number again.
  for (const { task, id } of mine) {
    const choice = choose(task, id);
    if (choice) return choice;
  }
  const n = recent.at(-1) ?? 0;
  return { task: tasks[0], n, fresh: freshOf(tasks[0], n) };
}
