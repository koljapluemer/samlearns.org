// Currency conversion: amounts to convert, how an estimate is graded, and what
// the learner's earlier answers say. No DOM, so the tests run it in Node.

/** What one euro buys, by currency code. @typedef {Record<string, number>} Rates */
/** @typedef {{ date: string, rates: Rates }} Snapshot */
/** What an answer's event keeps; `peeked` when the hidden rate was looked up. @typedef {{ from: string, to: string, amount: number, rate: number, guess: number, level: number, peeked?: boolean }} Trial */
/** @typedef {{ score?: number, data?: unknown }} Event */
/** @typedef {-2 | -1 | 1 | 2} Score */
/** @typedef {'everyday' | 'large' | 'both'} Size */
/** @typedef {'both' | 'home' | 'away'} Direction */

/** The amounts get harder to round: one, two, then three significant digits, as on a price tag. */
export const LEVELS = 3;
/** What the amounts are worth, in euros, from and to. @type {Record<Size, [number, number]>} */
export const SIZES = { everyday: [1, 200], large: [200, 20_000], both: [1, 20_000] };
/** An estimate this close (as a share of the exact value) is spot on, close, or a bit off. */
export const SPOT_ON = 0.03, CLOSE = 0.1, ROUGH = 0.25;
/** The error scale of the pictures ends where an answer is this many times the exact value, or one in so many. */
export const SCALE_END = 1.6;

/** @param {unknown} data @returns {data is Trial} */
const isTrial = data => {
  const trial = /** @type {Partial<Trial> | null} */ (data);
  return typeof trial === 'object' && trial !== null && typeof trial.from === 'string' && typeof trial.to === 'string'
    && [trial.amount, trial.rate, trial.guess].every(value => typeof value === 'number' && Number.isFinite(value))
    && Number(trial.amount) > 0 && Number(trial.rate) > 0 && Number(trial.guess) >= 0;
};

/**
 * Two currencies as people quote them: one unit of the dearer currency in the other.
 * @param {Rates} rates @param {string} a @param {string} b @returns {{ one: string, many: string, rate: number }}
 */
export function quote(rates, a, b) {
  const [one, many] = rates[a] <= rates[b] ? [a, b] : [b, a];
  return { one, many, rate: rates[many] / rates[one] };
}

/**
 * Newer rates from the service's answer, for the currencies the view knows. Undefined when the answer is not usable.
 * @param {unknown} answer `[{ date, quote, rate }]`, one euro in each currency @param {Snapshot} known
 * @returns {Snapshot | undefined}
 */
export function liveRates(answer, known) {
  if (!Array.isArray(answer)) return undefined;
  /** @type {Rates} */
  const rates = {};
  let date = '';
  for (const entry of answer) {
    const { date: day, quote: code, rate } = entry ?? {};
    if (typeof code !== 'string' || !Object.hasOwn(known.rates, code) || typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) continue;
    rates[code] = rate;
    if (typeof day === 'string' && /^\d{4}-\d\d-\d\d$/u.test(day) && day > date) date = day;
  }
  // Most of them, and no older than what the view carries.
  if (Object.keys(rates).length < Object.keys(known.rates).length / 2 || date < known.date) return undefined;
  return { date, rates: { ...known.rates, ...rates, EUR: 1 } };
}

/**
 * An amount to convert, in the currency it is given in.
 * @param {() => number} random @param {{ perEuro: number, size: Size, level: number, avoid?: number }} options
 * `perEuro` is what one euro buys of that currency; `avoid` is the amount asked last.
 */
export function amountFor(random, { perEuro, size, level, avoid }) {
  const [low, high] = SIZES[size];
  for (let tries = 0; ; tries++) {
    const worth = low * (high / low) ** random();
    const amount = Math.max(0.01, Math.round(Number((worth * perEuro).toPrecision(level)) * 100) / 100);
    if (amount !== avoid || tries > 8) return amount;
  }
}

/**
 * What the learner typed as a number, or null. Both `2.5` and `2,5` are two and a half in any language; a lone
 * separator before three digits groups thousands, unless it is the language's decimal mark.
 * @param {string} text @param {string} [decimal] the language's decimal mark
 */
export function parseAmount(text, decimal = '.') {
  const clean = text.replace(/[\s'’]/gu, '');
  if (!/^(?:\d[\d.,]*|[.,]\d+)$/u.test(clean)) return null;
  const marks = clean.replace(/\d/gu, '');
  let mark = '';
  if (marks.includes('.') && marks.includes(',')) {
    mark = /** @type {string} */ (marks.at(-1));
    if (marks.indexOf(mark) !== marks.length - 1) return null;
  } else if (marks.length === 1) {
    const [whole, rest] = clean.split(marks);
    const groups = rest.length === 3 && /^[1-9]\d{0,2}$/u.test(whole) && marks !== decimal;
    if (!groups) mark = marks;
  }
  const [whole, fraction = ''] = mark ? clean.split(mark) : [clean];
  const value = Number(`${whole.replace(/[.,]/gu, '') || '0'}.${fraction || '0'}`);
  return Number.isFinite(value) ? value : null;
}

/** How far off an estimate is: 0.1 is a tenth too high, -0.5 half of the exact value. @param {number} guess @param {number} exact */
export const errorOf = (guess, exact) => guess / exact - 1;

/** @param {number} error @returns {Score} */
export function scoreOf(error) {
  // To a millionth, so that 103 for 100 is three percent off and no more.
  const off = Math.round(Math.abs(error) * 1e6) / 1e6;
  return off <= SPOT_ON ? 2 : off <= CLOSE ? 1 : off <= ROUGH ? -1 : -2;
}

/**
 * The power of ten an estimate is off by when its digits fit: 1 for ten times too much, -2 for a hundredth. Else 0.
 * @param {number} guess @param {number} exact
 */
export function magnitudeSlip(guess, exact) {
  if (!(guess > 0)) return 0;
  const power = Math.round(Math.log10(guess / exact));
  return power !== 0 && scoreOf(errorOf(guess / 10 ** power, exact)) > 0 ? power : 0;
}

/**
 * Where an error sits on the scale of the pictures: -1 at the low end, 0 for exact, 1 at the high end. The scale
 * is in ratios, so half and double are equally far out.
 * @param {number} error
 */
export function place(error) {
  if (error <= -1) return -1;
  return Math.max(-1, Math.min(1, Math.log(1 + error) / Math.log(SCALE_END)));
}

/**
 * A number easy to calculate with that is within three percent of a rate: multiply or divide by it.
 * @param {number} rate what one unit of the given currency is in the other
 * @returns {{ op: 'times' | 'divide' | 'same', factor: number }}
 */
export function ruleOfThumb(rate) {
  const divide = rate < 1;
  const exact = divide ? 1 / rate : rate;
  const power = 10 ** Math.floor(Math.log10(exact));
  // The simplest first: one digit, then a half step such as 1.5 or 55, then two digits.
  const candidates = [Number(exact.toPrecision(1)), (Math.round(exact / power - 0.5) + 0.5) * power, Number(exact.toPrecision(2))];
  const factor = Number((candidates.find(value => value > 0 && scoreOf(value / exact - 1) === 2) ?? Number(exact.toPrecision(3))).toPrecision(3));
  return { op: factor === 1 ? 'same' : divide ? 'divide' : 'times', factor };
}

/**
 * The learner's answers so far, oldest first, with how far off each was.
 * @param {Event[]} events @returns {(Trial & { error: number, score: Score })[]}
 */
export function answers(events) {
  return events.flatMap(({ data }) => {
    if (!isTrial(data)) return [];
    const error = errorOf(data.guess, data.amount * data.rate);
    return [{ ...data, error, score: scoreOf(error) }];
  });
}

/**
 * How hard the amounts in one direction are by now. Four close answers out of five at a level lead to the next,
 * three misses out of four lead back.
 * @param {Event[]} events @param {string} from @param {string} to @returns {number} from 1 to LEVELS
 */
export function levelOf(events, from, to) {
  let level = 1;
  /** @type {boolean[]} */
  let close = [];
  for (const trial of answers(events)) {
    if (trial.from !== from || trial.to !== to || trial.level !== level) continue;
    close.push(trial.score > 0);
    if (close.length >= 5 && close.slice(-5).filter(Boolean).length >= 4 && level < LEVELS) { level += 1; close = []; }
    else if (close.length >= 4 && close.slice(-4).filter(Boolean).length <= 1 && level > 1) { level -= 1; close = []; }
  }
  return level;
}

/**
 * Whether the learner converts between two currencies without being told the rate. It is shown until three
 * answers in a row are close, and again after two misses in a row without it. An answer for which the hidden
 * rate was looked up says nothing either way.
 * @param {Event[]} events @param {string} a @param {string} b
 */
export function rateKnown(events, a, b) {
  let known = false;
  let run = 0;
  for (const { from, to, score, peeked } of answers(events)) {
    if (!(from === a && to === b) && !(from === b && to === a)) continue;
    if (peeked) { run = 0; continue; }
    // A run of close answers while the rate shows, of misses once it is hidden.
    run = score > 0 !== known ? run + 1 : 0;
    if (run >= (known ? 2 : 3)) { known = !known; run = 0; }
  }
  return known;
}

/**
 * Which way the learner's recent answers lean: the middle one of the last twelve errors, when it is at least
 * five percent and three in four lean the same way. Else 0.
 * @param {number[]} errors oldest first
 */
export function lean(errors) {
  const recent = errors.slice(-12);
  if (recent.length < 6) return 0;
  const sorted = [...recent].sort((a, b) => a - b);
  const middle = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
  const same = recent.filter(error => Math.sign(error) === Math.sign(middle)).length;
  return Math.abs(middle) >= 0.05 && same >= recent.length * 0.75 ? middle : 0;
}

/**
 * The direction of the next question: the one chosen, or by chance, but never a fourth time the same in a row.
 * @param {() => number} random @param {Direction} direction @param {('home' | 'away')[]} recent the last directions, oldest first
 * @returns {'home' | 'away'}
 */
export function nextDirection(random, direction, recent) {
  if (direction !== 'both') return direction;
  const last = recent.slice(-3);
  if (last.length === 3 && last.every(way => way === last[0])) return last[0] === 'home' ? 'away' : 'home';
  return random() < 0.5 ? 'home' : 'away';
}
