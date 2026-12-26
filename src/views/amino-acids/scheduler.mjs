// What to practise next. A card is one thing to know: a facet of an amino acid
// (`Leu/code1`), a fact (`fact/gaba`) or a set (`set/bcaa`). The learner's
// state is replayed from the view's events on every step, so a change here
// changes every learner's schedule. src/views/amino-acids/amino-acids.test.mjs pins it.
import { State } from 'ts-fsrs';
import { isDue, retrievability, review } from 'theadoc/srs';
import { AMINO_ACIDS, BY_ID, FACTS, GROUPS, SETS, essentiality } from './data.mjs';

/** @typedef {import('theadoc/srs').Card} Card */
/** @typedef {import('theadoc/srs').Score} Score */
/** @typedef {Pick<import('theadoc').LearningEvent, 'at' | 'data' | 'score'>} Event */
/** @typedef {'name' | 'code3' | 'code1' | 'class' | 'essential' | 'fate'} Facet */
/** @typedef {'three' | 'two'} Scheme */
/**
 * `settled` holds the cards that were settled at some time: a later slip does
 * not lock again what they opened. `picks` holds wrong answers, latest first.
 * @typedef {{ cards: Map<string, Card>, settled: Set<string>, introduced: Set<string>, picks: Map<string, string[]> }} Progress
 */
/**
 * @typedef {{ kind: 'intro', cards: [string] } | { kind: 'ask', cards: [string] }
 *   | { kind: 'sort', facet: Facet, cards: string[] } | { kind: 'peptide', facet: Facet, cards: string[] }} Item
 */

/** In the order they open within an amino acid. `name` is structure ↔ name. */
export const FACETS = /** @type {Facet[]} */ (['name', 'code3', 'code1', 'class', 'essential', 'fate']);
const SORTABLE = new Set(['class', 'essential', 'fate']);
const IN_PEPTIDES = new Set(['name', 'code1']);

const MAX_UNSETTLED = 8;
const SORT = { min: 4, max: 8 };
export const PEPTIDE = 3;

/** The two parts of a card's key: an amino acid and facet, or `fact`/`set` and its ID. @param {string} key */
export function parts(key) {
  const [first, second] = key.split('/');
  return { first, second };
}

// New cards come in stages: while one group's names are new, the group before
// gets its codes, the one before that its classes. Facts and sets come last.
/** @type {{ key: string, stage: number, rank: number, needs: string[] }[]} */
const DECK = [
  ...AMINO_ACIDS.flatMap(acid => FACETS.map((facet, rank) => ({
    key: `${acid.id}/${facet}`, stage: acid.group + rank, rank,
    needs: rank ? [`${acid.id}/${FACETS[rank - 1]}`] : [],
  }))),
  ...[...FACTS.map(({ id, answer }) => ({ key: `fact/${id}`, about: [answer] })), ...SETS.map(({ id, members }) => ({ key: `set/${id}`, about: members }))]
    .map(({ key, about }) => ({
      key, rank: FACETS.length, needs: about.map(id => `${id}/fate`),
      stage: FACETS.length + Math.max(...about.map(id => BY_ID.get(id)?.group ?? 0)),
    })),
].sort((a, b) => a.stage - b.stage || a.rank - b.rank);
const KEYS = new Set(DECK.map(({ key }) => key));

/** Whether an answer about essentiality was given under a scheme with the same right answer. @param {string} key @param {unknown} then @param {Scheme} now */
function sameAnswer(key, then, now) {
  const { first, second } = parts(key);
  const acid = BY_ID.get(first);
  return second !== 'essential' || !acid || essentiality(acid, then === 'two' ? 'two' : 'three') === essentiality(acid, now);
}

/** @param {Event[]} events oldest first @param {Scheme} scheme @returns {Progress} */
export function replay(events, scheme) {
  /** @type {Progress} */
  const progress = { cards: new Map(), settled: new Set(), introduced: new Set(), picks: new Map() };
  for (const { at, data, score } of events) {
    if (typeof data?.intro === 'string' && BY_ID.has(data.intro)) progress.introduced.add(data.intro);
    const key = data?.card;
    if (typeof key !== 'string' || !KEYS.has(key) || score === undefined || !sameAnswer(key, data?.scheme, scheme)) continue;
    review(progress.cards, key, new Date(at), /** @type {Score} */ (score));
    if (isSettled(progress, key)) progress.settled.add(key);
    const picked = data?.picked;
    if (typeof picked === 'string') progress.picks.set(key, [picked, ...(progress.picks.get(key) ?? []).filter(other => other !== picked)]);
  }
  return progress;
}

/** Whether a card is past its first steps: about two right answers. @param {Progress} progress @param {string} key */
export const isSettled = ({ cards }, key) => cards.get(key)?.state === State.Review;

/** Cards that may be started now, in order. @param {Progress} progress */
export function openCards(progress) {
  const { cards, settled, introduced } = progress;
  const closed = GROUPS.findIndex(group => group.some(id => !settled.has(`${id}/name`)));
  const lastGroup = closed < 0 ? GROUPS.length - 1 : closed;
  const fresh = DECK.filter(({ key, needs }) => !cards.has(key) && needs.every(need => cards.has(need))
    && (BY_ID.get(parts(key).first)?.group ?? 0) <= lastGroup).map(({ key }) => key);
  // An introduced amino acid whose name was never asked is under way already.
  const started = fresh.filter(key => introduced.has(parts(key).first) && parts(key).second === 'name');
  const unsettled = [...cards.keys()].filter(key => !isSettled(progress, key)).length + started.length;
  return unsettled < MAX_UNSETTLED ? [...started, ...fresh.filter(key => !started.includes(key))] : started;
}

/**
 * The next thing to do. There always is one.
 * @param {Progress} progress @param {{ kind: string, cards: string[] }} [last] what was just shown @param {Date} [now]
 * @returns {Item}
 */
export function next(progress, last, now = new Date()) {
  const { cards, introduced } = progress;
  const shown = new Set(last?.cards);
  const byRecall = [...cards].map(([key, card]) => ({ key, card, recall: retrievability(card, now) }))
    .sort((a, b) => a.recall - b.recall || a.card.due.getTime() - b.card.due.getTime());
  const due = byRecall.filter(({ key, card }) => isDue(card, now) && !shown.has(key)).map(({ key }) => key);
  if (due.length) {
    // A round takes the most urgent card along with others of its facet.
    const facet = /** @type {Facet} */ (parts(due[0]).second);
    const alike = due.filter(key => parts(key).second === facet);
    if (SORTABLE.has(facet) && alike.length >= SORT.min && last?.kind !== 'sort') return { kind: 'sort', facet, cards: alike.slice(0, SORT.max) };
    if (IN_PEPTIDES.has(facet) && alike.length >= PEPTIDE && last?.kind !== 'peptide') return { kind: 'peptide', facet, cards: alike.slice(0, PEPTIDE) };
    return { kind: 'ask', cards: [due[0]] };
  }
  const open = openCards(progress);
  const fresh = open.find(key => !shown.has(key));
  const early = byRecall.find(({ key }) => !shown.has(key))?.key;
  const key = fresh ?? early ?? open[0] ?? byRecall[0].key;
  const { first, second } = parts(key);
  return { kind: second === 'name' && !cards.has(key) && !introduced.has(first) ? 'intro' : 'ask', cards: [key] };
}
