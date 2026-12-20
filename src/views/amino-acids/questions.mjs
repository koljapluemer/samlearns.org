// How a card is asked: what is shown, what is wanted, and the wrong options.
import { AMINO_ACIDS, BY_ID, CLASSES, CONFUSABLE, FACTS, FATES, SETS, essentiality, essentialityGroups } from './data.mjs';
import { isSettled, parts } from './scheduler.mjs';

/** @typedef {import('./scheduler.mjs').Progress} Progress */
/** @typedef {import('./scheduler.mjs').Facet} Facet */
/** @typedef {import('./scheduler.mjs').Scheme} Scheme */
/** @typedef {'structure' | 'name' | 'code3' | 'code1'} Form how an amino acid is written */
/**
 * `about` is the amino acid the question is about, `right` the right option.
 * `wants` says what the options are: amino acids in some form, or categories.
 * `turned`: structures may be turned and mirrored.
 * @typedef {{
 *   card: string, about: string, shows: Form | 'both' | 'fact' | 'set', wants: Form | 'class' | 'essential' | 'fate',
 *   typed: boolean, turned: boolean, right: string, options: string[],
 * }} Question
 */

/** Days of stability after which a card may be asked by typing. */
const TYPE_FROM = 7;
const OPTIONS = 4;
/** Own wrong answers among the options, so that others still turn up. */
const OWN_PICKS = 2;

/** @template T @param {readonly T[]} list @param {() => number} random @returns {T[]} */
export function shuffle(list, random) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Wrong amino acids for a question: the learner's own wrong answers, then ones
 * that are easily confused, then any, those already introduced first.
 * @param {string} right @param {string[]} own @param {Set<string>} introduced @param {() => number} random @param {string[]} [avoid]
 */
export function distractors(right, own, introduced, random, avoid = []) {
  const others = shuffle(AMINO_ACIDS.map(({ id }) => id), random);
  const ranked = [...own.slice(0, OWN_PICKS), ...CONFUSABLE[right], ...others.filter(id => introduced.has(id)), ...others];
  return [...new Set(ranked)].filter(id => id !== right && BY_ID.has(id) && !avoid.includes(id)).slice(0, OPTIONS - 1);
}

/** The right category for an amino acid. @param {string} id @param {Facet} facet @param {Scheme} scheme @returns {string} */
export function category(id, facet, scheme) {
  const acid = /** @type {import('./data.mjs').AminoAcid} */ (BY_ID.get(id));
  return facet === 'class' ? acid.cls : facet === 'essential' ? essentiality(acid, scheme) : acid.fate;
}

/** @param {Facet} facet @param {Scheme} scheme @returns {string[]} */
export const categories = (facet, scheme) => (facet === 'class' ? CLASSES : facet === 'essential' ? essentialityGroups(scheme) : FATES);

/** @param {string} card @param {Progress} progress @param {Scheme} scheme @param {() => number} [random] @returns {Question} */
export function question(card, progress, scheme, random = Math.random) {
  const { first, second } = parts(card);
  const own = progress.picks.get(card) ?? [];
  const settled = isSettled(progress, card);
  const base = { card, typed: false, turned: false };
  /** @param {string} right @param {string[]} [avoid] */
  const among = (right, avoid) => shuffle([right, ...distractors(right, own, progress.introduced, random, avoid)], random);

  if (first === 'fact') {
    const { answer, avoid } = /** @type {typeof FACTS[number]} */ (FACTS.find(({ id }) => id === second));
    return { ...base, about: answer, shows: 'fact', wants: 'name', right: answer, options: among(answer, avoid) };
  }
  if (first === 'set') {
    const { members } = /** @type {typeof SETS[number]} */ (SETS.find(({ id }) => id === second));
    const right = members[Math.floor(random() * members.length)];
    return { ...base, about: right, shows: 'set', wants: 'name', right, options: among(right, members) };
  }
  const facet = /** @type {Facet} */ (second);
  if (facet === 'class' || facet === 'essential' || facet === 'fate') {
    // At first with the structure, from which a class can be read; later from memory.
    return { ...base, about: first, shows: settled ? 'name' : 'both', wants: facet, right: category(first, facet, scheme), options: categories(facet, scheme) };
  }
  const typed = settled && (progress.cards.get(card)?.stability ?? 0) >= TYPE_FROM && random() < 0.5;
  /** @type {[Form, Form][]} */
  const pairs = facet === 'name' ? [['structure', 'name'], ['name', 'structure']] : [['name', facet], [facet, 'name']];
  if (facet === 'code1' && settled) pairs.push(['code3', 'code1'], ['code1', 'code3']);
  // Codes straight from and to structures once both are known apart.
  if (facet !== 'name' && settled && isSettled(progress, `${first}/name`)) pairs.push(['structure', facet], [facet, 'structure']);
  const usable = typed ? pairs.filter(([, wants]) => wants !== 'structure') : pairs;
  const [shows, wants] = usable[Math.floor(random() * usable.length)];
  return { ...base, about: first, shows, wants, typed, turned: settled, right: first, options: typed ? [] : among(first) };
}

/**
 * Four sequences for a peptide of the given amino acids, one of them right.
 * Each wrong one differs at a position of its own, and sometimes at one more.
 * @param {string[]} right @param {Progress} progress @param {Facet} facet @param {() => number} [random]
 */
export function peptideOptions(right, progress, facet, random = Math.random) {
  const wrong = right.map((_, position) => {
    const also = random() < 0.5 ? (position + 1) % right.length : position;
    return right.map((id, index) => {
      if (index !== position && index !== also) return id;
      const pool = distractors(id, progress.picks.get(`${id}/${facet}`) ?? [], progress.introduced, random, right);
      return pool[Math.floor(random() * pool.length)];
    });
  });
  return shuffle([right, ...wrong], random);
}

/** Lower case without spaces and hyphens, and with umlauts written out. @param {string} text */
export const fold = text => text.normalize('NFC').toLowerCase()
  .replace(/[äöü]/g, letter => ({ ä: 'ae', ö: 'oe', ü: 'ue' })[letter] ?? letter).replace(/[\s\p{P}]/gu, '');

/** Whether one insertion, deletion or substitution turns one text into the other. @param {string} a @param {string} b */
function oneOff(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  const longer = Math.max(a.length, b.length);
  const skipA = a.length === longer ? 1 : 0;
  const skipB = b.length === longer ? 1 : 0;
  return a.slice(start + skipA) === b.slice(start + skipB);
}

/**
 * The amino acid a typed name means, if any. One wrong letter is forgiven
 * unless it could mean two amino acids.
 * @param {string} typed @param {Map<string, string[]>} names accepted spellings by amino acid
 */
export function readName(typed, names) {
  const text = fold(typed);
  const spelled = [...names].map(([id, spellings]) => ({ id, spellings: spellings.map(fold) }));
  const exact = spelled.find(({ spellings }) => spellings.includes(text));
  if (exact) return exact.id;
  const near = spelled.filter(({ spellings }) => spellings.some(spelling => oneOff(text, spelling)));
  return near.length === 1 ? near[0].id : undefined;
}

/** The amino acid a typed code means, if any. @param {string} typed @param {'code3' | 'code1'} form */
export const readCode = (typed, form) => AMINO_ACIDS.find(({ id, letter }) => fold(form === 'code3' ? id : letter) === fold(typed))?.id;
