// The calculations: each generator makes one question at a time, small enough
// to solve in the head, with one right answer and two wrong ones. The wrong
// ones come from typical slips where there are any, else from nearby numbers.
// An id is what the learning history is stored under: never rename one.
// `difficulty` runs from 1 (nearly everyone can do it) to 5; see learner.mjs.
// Each has an explanation in explanations.mjs.

/** @typedef {(key: string, values?: Record<string, string>) => string} Translate */
/**
 * `formula` is what to work out, `solution` how; both are formulas as a whole,
 * while `task` is text that marks its formulas with `$…$`; see text.mjs.
 * @typedef {{ task: string, formula?: string, answer: string, wrong: [string, string], solution: string }} Question
 */
/** @typedef {{ id: string, difficulty: number, make: (random: Random, t: Translate) => Question }} Generator */

/** Random choices from a source such as `Math.random`. */
export class Random {
  /** @param {() => number} source */
  constructor(source = Math.random) { this.source = source; }
  /** A whole number from `low` to `high`, both included. @param {number} low @param {number} high */
  int(low, high) { return low + Math.floor(this.source() * (high - low + 1)); }
  /** @template T @param {readonly T[]} list @returns {T} */
  of(list) { return list[this.int(0, list.length - 1)]; }
  /** @template T @param {readonly T[]} list @returns {T[]} */
  shuffled(list) {
    const copy = [...list];
    for (let index = copy.length - 1; index > 0; index--) {
      const other = this.int(0, index);
      [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
  }
  /** The first try that passes. @template T @param {() => T} make @param {(value: T) => boolean} passes @returns {T} */
  until(make, passes) {
    for (let tries = 0; tries < 1000; tries++) {
      const value = make();
      if (passes(value)) return value;
    }
    throw new Error('No question fits');
  }
}

/** The remainder, never negative. @param {number} a @param {number} n */
export const mod = (a, n) => ((a % n) + n) % n;
/** @param {number} a @param {number} b @returns {number} */
export const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
/** @param {number} a @param {number} n */
export const inverse = (a, n) => {
  for (let x = 1; x < n; x++) if (mod(a * x, n) === 1) return x;
  throw new Error(`${a} has no inverse modulo ${n}`);
};
/** @param {number} a @param {number} k @param {number} n */
export const power = (a, k, n) => {
  let result = 1;
  for (let step = 0; step < k; step++) result = mod(result * a, n);
  return result;
};
/** @param {number} value */
const letter = value => String.fromCharCode(65 + mod(value, 26));
/** With a proper minus sign. @param {number} value */
const num = value => String(value).replace('-', '−');
/** `17 = 3 · 5 + 2` @param {number} a @param {number} n */
const division = (a, n) => `${num(a)} = ${num(Math.floor(a / n))} · ${n} + ${mod(a, n)}`;
/** `= 17 = 3 · 5 + 2`, or `= 4` when there is nothing left to reduce. @param {number} a @param {number} n */
const reduced = (a, n) => a >= 0 && a < n ? String(a) : division(a, n);

/**
 * Two wrong answers: slips first, in random order, then numbers ever further
 * from the right one. All lie between `low` and `high`.
 * @param {Random} random @param {number} answer @param {number[]} slips @param {number} low @param {number} high
 * @returns {[number, number]}
 */
function wrongs(random, answer, slips, low, high) {
  const near = Array.from({ length: Math.max(high - answer, answer - low, 0) }, (_, step) => random.shuffled([answer - step - 1, answer + step + 1])).flat();
  const fits = [...new Set([...random.shuffled(slips), ...near])].filter(value => Number.isInteger(value) && value !== answer && value >= low && value <= high);
  if (fits.length < 2) throw new Error(`No two wrong answers for ${answer}`);
  return [fits[0], fits[1]];
}

/** A question whose answer is a remainder modulo n. @param {Random} random @param {number} n @param {number} answer @param {number[]} slips @param {Omit<Question, 'answer' | 'wrong'>} rest @returns {Question} */
function residue(random, n, answer, slips, rest) {
  const [one, two] = wrongs(random, answer, slips, 0, n - 1);
  return { ...rest, answer: String(answer), wrong: [String(one), String(two)] };
}

/** A question whose answer is a letter. @param {Random} random @param {number} answer @param {number[]} slips @param {Omit<Question, 'answer' | 'wrong'>} rest @returns {Question} */
function letters(random, answer, slips, rest) {
  const [one, two] = wrongs(random, mod(answer, 26), slips.map(slip => mod(slip, 26)), 0, 25);
  return { ...rest, answer: letter(answer), wrong: [letter(one), letter(two)] };
}

/** The values of a that have an inverse modulo 26. */
const UNITS = Array.from({ length: 26 }, (_, a) => a).filter(a => gcd(a, 26) === 1);
/** A modulus and an element with an inverse that is not its own. @param {Random} random @param {readonly number[]} moduli @returns {[number, number]} */
const unit = (random, moduli) => random.until(() => {
  const n = random.of(moduli);
  return /** @type {[number, number]} */ ([n, random.int(2, n - 2)]);
}, ([n, a]) => gcd(a, n) === 1 && inverse(a, n) !== a);

/** @type {Generator[]} */
export const generators = [
  // Remainders
  { id: 'calc.reduce', difficulty: 1, make(random, t) {
    const n = random.int(3, 12), q = random.int(2, 8), r = random.int(0, n - 1), a = q * n + r;
    return residue(random, n, r, [q, n - r], { task: t('task.compute'), formula: `${a} mod ${n}`, solution: division(a, n) });
  } },
  { id: 'calc.reduce-large', difficulty: 3, make(random, t) {
    const n = random.of([7, 8, 9, 11, 12, 13, 15]), q = random.int(11, 25), r = random.int(1, n - 1), a = q * n + r;
    return residue(random, n, r, [n - r], { task: t('task.compute'), formula: `${a} mod ${n}`, solution: division(a, n) });
  } },
  { id: 'calc.negative', difficulty: 3, make(random, t) {
    const n = random.int(5, 13), a = random.until(() => random.int(1, 3 * n), value => mod(2 * value, n) !== 0);
    return residue(random, n, mod(-a, n), [mod(a, n)], { task: t('task.compute'), formula: `(−${a}) mod ${n}`, solution: division(-a, n) });
  } },
  { id: 'calc.add', difficulty: 1, make(random, t) {
    const n = random.int(5, 13), a = random.int(5, 25), b = random.int(5, 35), sum = a + b;
    return residue(random, n, mod(sum, n), [Math.floor(sum / n)], { task: t('task.compute'), formula: `(${a} + ${b}) mod ${n}`, solution: `${a} + ${b} = ${reduced(sum, n)}` });
  } },
  { id: 'calc.subtract', difficulty: 3, make(random, t) {
    const n = random.int(5, 13), a = random.int(2, 15), b = random.until(() => a + random.int(1, 25), value => mod(2 * (value - a), n) !== 0);
    return residue(random, n, mod(a - b, n), [mod(b - a, n)], { task: t('task.compute'), formula: `(${a} − ${b}) mod ${n}`, solution: `${a} − ${b} = ${division(a - b, n)}` });
  } },
  { id: 'calc.multiply', difficulty: 2, make(random, t) {
    const n = random.int(5, 13), a = random.int(3, 12), b = random.int(3, 9);
    return residue(random, n, mod(a * b, n), [mod(a + b, n)], { task: t('task.compute'), formula: `(${a} · ${b}) mod ${n}`, solution: `${a} · ${b} = ${reduced(a * b, n)}` });
  } },
  { id: 'calc.reduce-first', difficulty: 3, make(random, t) {
    const n = random.int(5, 12), [a, b] = random.until(() => [random.int(n + 2, 60), random.int(n + 2, 60)], pair => pair.every(value => mod(value, n) > 1));
    const x = mod(a, n), y = mod(b, n);
    return residue(random, n, mod(x * y, n), [mod(x + y, n)], { task: t('task.compute'), formula: `(${a} · ${b}) mod ${n}`, solution: `${a} ≡ ${x}, ${b} ≡ ${y} ⇒ ${x} · ${y} = ${reduced(x * y, n)}` });
  } },
  { id: 'calc.near-modulus', difficulty: 4, make(random, t) {
    const n = random.int(23, 40), i = random.int(1, 5), j = random.int(2, 4), a = n - i, b = n - j;
    return residue(random, n, i * j, [n - i * j, i + j], { task: t('task.compute'), formula: `(${a} · ${b}) mod ${n}`, solution: `${a} ≡ −${i}, ${b} ≡ −${j} ⇒ (−${i}) · (−${j}) = ${i * j}` });
  } },
  { id: 'calc.congruent', difficulty: 2, make(random, t) {
    const n = random.int(4, 12), a = random.int(1, 20);
    const steps = random.of([-2, -1, 2, 3, 4]), right = a + steps * n;
    const [one, two] = random.shuffled([-2, -1, 1, 2]).filter(shift => mod(shift, n) !== 0);
    return { task: t('task.congruent', { a: String(a), n: String(n) }), answer: num(right), wrong: [num(right + one), num(right + two)],
      solution: `${num(right)} − ${a} = ${num(right - a)} = ${num(steps)} · ${n}` };
  } },
  { id: 'calc.power', difficulty: 3, make(random, t) {
    const [a, k] = random.of([[2, 4], [2, 5], [2, 6], [3, 3], [3, 4], [4, 3], [5, 3], [6, 2], [7, 2], [8, 2], [9, 2], [11, 2], [12, 2]]);
    const n = random.until(() => random.int(5, 13), value => value !== a);
    return residue(random, n, power(a, k, n), [mod(a * k, n)], { task: t('task.compute'), formula: `${a}^{${k}} mod ${n}`, solution: `${a}^{${k}} = ${reduced(a ** k, n)}` });
  } },
  { id: 'calc.power-of-one', difficulty: 3, make(random, t) {
    const n = random.int(5, 13), sign = random.of([1, -1]), a = random.int(1, 4) * n + sign, k = random.int(5, 60);
    const answer = sign === 1 || k % 2 === 0 ? 1 : n - 1;
    const base = sign === 1 ? '1' : '(−1)';
    return residue(random, n, answer, [1, n - 1, 0], { task: t('task.compute'), formula: `${a}^{${k}} mod ${n}`,
      solution: `${a} ≡ ${sign === 1 ? '1' : '−1'} ⇒ ${base}^{${k}} = ${answer === 1 ? '1' : `−1 ≡ ${n - 1}`}` });
  } },
  { id: 'calc.power-cycle', difficulty: 4, make(random, t) {
    const [a, n, order] = random.of([[2, 7, 3], [2, 5, 4], [2, 15, 4], [2, 9, 6], [2, 31, 5], [3, 13, 3], [3, 10, 4], [3, 5, 4], [4, 7, 3], [5, 13, 4]]);
    const q = random.int(3, 8), s = random.int(1, order - 1), k = q * order + s, answer = power(a, s, n);
    return residue(random, n, answer, [...Array.from({ length: order }, (_, step) => power(a, step, n)), mod(a * k, n)], { task: t('task.compute'), formula: `${a}^{${k}} mod ${n}`,
      solution: `${a}^{${order}} = ${a ** order} ≡ 1, ${k} = ${q} · ${order} + ${s} ⇒ ${a}^{${s}}${s > 1 ? ` = ${a ** s}` : ''}${a ** s >= n ? ` ≡ ${answer}` : ''}` });
  } },

  // Greatest common divisors
  { id: 'calc.gcd', difficulty: 2, make(random, t) {
    const g = random.int(2, 9), [u, v] = random.until(() => [random.int(2, 9), random.int(2, 9)], ([x, y]) => x > y && gcd(x, y) === 1);
    const [one, two] = wrongs(random, g, [1, 2 * g, g * (u - v), ...[2, 3].filter(part => g % part === 0).map(part => g / part)], 1, g * v);
    return { task: t('task.compute'), formula: `${t('gcd')}(${g * u}, ${g * v})`, answer: String(g), wrong: [String(one), String(two)], solution: `${g * u} = ${u} · ${g}, ${g * v} = ${v} · ${g}` };
  } },
  { id: 'calc.gcd-step', difficulty: 3, make(random, t) {
    const b = random.int(12, 60), q = random.int(2, 5), r = random.int(2, b - 1), a = q * b + r;
    const [one, two] = wrongs(random, r, [q, b - r, a - b], 1, a);
    return { task: t('task.gcd-step'), formula: `${t('gcd')}(${a}, ${b}) = ${t('gcd')}(${b}, ?)`, answer: String(r), wrong: [String(one), String(two)], solution: division(a, b) };
  } },
  { id: 'calc.gcd-euclid', difficulty: 4, make(random, t) {
    const g = random.int(2, 12);
    // Built from the end: each number leaves the one before the last as its remainder.
    const steps = [g, g * random.int(2, 4)];
    for (let step = 0; step < 2; step++) steps.push(random.int(1, 3) * /** @type {number} */ (steps.at(-1)) + /** @type {number} */ (steps.at(-2)));
    const [d, c, b, a] = steps;
    const [one, two] = wrongs(random, g, [1, 2 * g, c, ...[2, 3].filter(part => g % part === 0).map(part => g / part)], 1, c);
    const name = t('gcd');
    return { task: t('task.compute'), formula: `${name}(${a}, ${b})`, answer: String(g), wrong: [String(one), String(two)], solution: `${name}(${a}, ${b}) = ${name}(${b}, ${c}) = ${name}(${c}, ${d}) = ${d}` };
  } },

  // Inverses
  { id: 'calc.inverse-exists', difficulty: 3, make(random, t) {
    const n = random.of([6, 8, 9, 10, 12, 14, 15, 26]);
    const others = Array.from({ length: n - 2 }, (_, index) => index + 2);
    const right = random.of(others.filter(a => gcd(a, n) === 1));
    const [one, two] = random.shuffled(others.filter(a => gcd(a, n) > 1));
    return { task: t('task.inverse-exists', { n: String(n) }), answer: String(right), wrong: [String(one), String(two)],
      solution: `${t('gcd')}(${right}, ${n}) = 1, ${t('gcd')}(${one}, ${n}) = ${gcd(one, n)}, ${t('gcd')}(${two}, ${n}) = ${gcd(two, n)}` };
  } },
  { id: 'calc.inverse', difficulty: 3, make(random, t) {
    const [n, a] = unit(random, [5, 7, 8, 9, 10, 11, 13]), answer = inverse(a, n);
    return residue(random, n, answer, [n - a], { task: t('task.compute'), formula: `${a}^{−1} mod ${n}`, solution: `${a} · ${answer} = ${division(a * answer, n)}` });
  } },
  { id: 'calc.inverse-read', difficulty: 2, make(random, t) {
    const [n, a] = unit(random, [19, 23, 26, 29, 31, 48]), answer = inverse(a, n), k = (a * answer - 1) / n;
    return residue(random, n, answer, [k, n - answer, n - a], { task: t('task.inverse-read', { a: String(a), n: String(n) }), formula: `${a} · ${answer} = ${k} · ${n} + 1`, solution: `${a} · ${answer} ≡ 1 mod ${n}` });
  } },
  { id: 'calc.inverse-extended', difficulty: 4, make(random, t) {
    const [n, a] = random.until(() => unit(random, [17, 19, 23, 26, 29, 31, 48]), ([m, b]) => inverse(b, m) > m / 2);
    const answer = inverse(a, n), s = n - answer, k = (a * s + 1) / n;
    return residue(random, n, answer, [s, k, n - k], { task: t('task.inverse-read', { a: String(a), n: String(n) }), formula: `${k === 1 ? '' : `${k} · `}${n} − ${s} · ${a} = 1`, solution: `−${s} · ${a} ≡ 1, −${s} ≡ ${n} − ${s} = ${answer}` });
  } },
  { id: 'calc.divide', difficulty: 4, make(random, t) {
    const [n, a] = unit(random, [5, 7, 9, 11, 13]), b = random.int(2, Math.min(n - 1, 6)), i = inverse(a, n);
    return residue(random, n, mod(b * i, n), [mod(a * b, n), i], { task: t('task.compute'), formula: `(${b} · ${a}^{−1}) mod ${n}`, solution: `${a}^{−1} ≡ ${i} ⇒ ${b} · ${i} = ${reduced(b * i, n)}` });
  } },
  { id: 'calc.solve', difficulty: 4, make(random, t) {
    const [n, a] = unit(random, [7, 9, 11, 13]), x = random.int(2, n - 1), b = mod(a * x, n);
    return residue(random, n, x, [mod(b - a, n), mod(a * b, n)], { task: t('task.solve'), formula: `${a} · x ≡ ${b} mod ${n}`, solution: `${a} · ${x} = ${reduced(a * x, n)}` });
  } },

  // Letters and the Caesar cipher
  { id: 'calc.letter', difficulty: 2, make(random, t) {
    const value = random.until(() => random.int(3, 25), value => value % 5 !== 4), landmark = value - (value + 1) % 5;
    return residue(random, 27, value, [value + 1, value - 1], { task: t('task.letter'), formula: letter(value), solution: value < 4 ? `A = 0, ${letter(value)} = ${value}` : `${letter(landmark)} = ${landmark}, ${letter(value)} = ${landmark} + ${value - landmark} = ${value}` });
  } },
  { id: 'calc.caesar-encrypt', difficulty: 2, make(random, t) {
    const m = random.int(0, 25), k = random.int(2, 9);
    return letters(random, m + k, [m - k, m + k - 1, m + k + 1], { task: t('task.caesar-encrypt', { k: String(k) }), formula: `${letter(m)} → ?`, solution: `${m} + ${k} = ${m + k}${m + k > 25 ? ` ≡ ${m + k - 26}` : ''} ⇒ ${letter(m + k)}` });
  } },
  { id: 'calc.caesar-decrypt', difficulty: 2, make(random, t) {
    const c = random.int(0, 25), k = random.int(2, 9);
    return letters(random, c - k, [c + k, c - k - 1, c - k + 1], { task: t('task.caesar-decrypt', { k: String(k) }), formula: `? → ${letter(c)}`, solution: `${c} − ${k} = ${num(c - k)}${c < k ? ` ≡ ${c - k + 26}` : ''} ⇒ ${letter(c - k)}` });
  } },
  { id: 'calc.caesar-key', difficulty: 3, make(random, t) {
    const m = random.int(0, 25), k = random.int(2, 24);
    return residue(random, 26, k, [26 - k, k - 1, k + 1], { task: t('task.caesar-key'), formula: `${letter(m)} → ${letter(m + k)}`, solution: `${mod(m + k, 26)} − ${m} = ${num(mod(m + k, 26) - m)}${m + k > 25 ? ` ≡ ${k}` : ''}` });
  } },
  { id: 'calc.caesar-frequency', difficulty: 3, make(random, t) {
    const k = random.until(() => random.int(2, 24), value => value !== 4 && value !== 22), c = mod(4 + k, 26);
    return residue(random, 26, k, [c, 26 - k], { task: t('task.caesar-frequency', { letter: letter(c) }), solution: `E → ${letter(c)}: ${c} − 4 = ${num(c - 4)}${c < 4 ? ` ≡ ${k}` : ''}` });
  } },

  // The affine cipher
  { id: 'calc.affine-encrypt', difficulty: 3, make(random, t) {
    const a = random.of([3, 5, 7, 9]), m = random.int(2, 9), b = random.int(1, 15), c = a * m + b;
    return residue(random, 26, mod(c, 26), [mod(a * m, 26), mod(a * (m + b), 26)], { task: t('task.affine-encrypt', { a: String(a), b: String(b) }), formula: `m = ${m}`, solution: `${a} · ${m} + ${b} = ${reduced(c, 26)}` });
  } },
  { id: 'calc.affine-letter', difficulty: 4, make(random, t) {
    const a = random.of([3, 5, 7]), m = random.int(2, 9), b = random.int(1, 12), c = a * m + b;
    return letters(random, c, [a * m, c + 1, c - 1], { task: t('task.affine-encrypt', { a: String(a), b: String(b) }), formula: `${letter(m)} → ?`, solution: `${letter(m)} = ${m}, ${a} · ${m} + ${b} = ${reduced(c, 26)} ⇒ ${letter(c)}` });
  } },
  { id: 'calc.affine-key-valid', difficulty: 3, make(random, t) {
    const right = random.of(UNITS.filter(a => a > 1)), [even] = random.shuffled([4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]);
    const other = random.of([13, 13, 2, even === 24 ? 6 : 24]);
    return { task: t('task.affine-key-valid'), answer: String(right), wrong: [String(even), String(other)],
      solution: `${t('gcd')}(${right}, 26) = 1, ${t('gcd')}(${even}, 26) = 2, ${t('gcd')}(${other}, 26) = ${gcd(other, 26)}` };
  } },
  { id: 'calc.affine-decrypt', difficulty: 5, make(random, t) {
    const a = random.of([3, 5, 7, 9, 21, 15]), i = inverse(a, 26), b = random.int(2, 15), d = random.int(2, 5), c = b + d;
    return residue(random, 26, mod(i * d, 26), [mod(i * c - b, 26), mod(a * d, 26)], { task: t('task.affine-decrypt', { a: String(a), b: String(b) }), formula: `c = ${c}, ${a}^{−1} ≡ ${i}`, solution: `${i} · (${c} − ${b}) = ${i} · ${d} = ${reduced(i * d, 26)}` });
  } },
  { id: 'calc.affine-find-b', difficulty: 3, make(random, t) {
    const b = random.int(2, 24);
    return residue(random, 26, b, [26 - b, b + 1, b - 1], { task: t('task.affine-find-b'), formula: `A → ${letter(b)}`, solution: `a · 0 + b = ${b}` });
  } },
  { id: 'calc.affine-find-a', difficulty: 4, make(random, t) {
    const a = random.of(UNITS.filter(value => value > 1)), b = random.int(1, 20), c = mod(a + b, 26);
    return residue(random, 26, a, [c, mod(-a, 26)], { task: t('task.affine-find-a'), formula: `0 → ${b}, 1 → ${c}`, solution: `(a · 1 + b) − (a · 0 + b) = ${c} − ${b} = ${num(c - b)}${c < b ? ` ≡ ${a}` : ''}` });
  } },
  { id: 'calc.affine-break', difficulty: 5, make(random, t) {
    // Only keys whose last product stays within reach of the head.
    const [a, gap] = random.until(() => [random.of(UNITS), random.of([3, 5, 7])], ([x, y]) => x > 1 && mod(x * y, 26) > 1 && mod(x * y, 26) * inverse(y, 26) <= 110);
    const m = random.int(1, 8), b = random.int(0, 25);
    const c = mod(a * m + b, 26), e = mod(a * (m + gap) + b, 26), i = inverse(gap, 26), d = mod(e - c, 26);
    return residue(random, 26, a, [d, i, mod(gap * d, 26)], { task: t('task.affine-break'), formula: `${m} → ${c}, ${m + gap} → ${e}, ${gap}^{−1} ≡ ${i}`,
      solution: `${gap} · a ≡ ${e} − ${c} ≡ ${d} ⇒ a ≡ ${i} · ${d} = ${reduced(i * d, 26)}` });
  } },

  // Key spaces and availability
  { id: 'calc.key-count', difficulty: 2, make(random, t) {
    const n = random.int(3, 10), answer = 2 ** n;
    const [one, two] = wrongs(random, answer, [2 * n, n * n, answer / 2, answer * 2], 1, 2 * answer);
    return { task: t('task.key-count', { n: String(n) }), answer: String(answer), wrong: [String(one), String(two)], solution: `2^{${n}} = ${answer}` };
  } },
  { id: 'calc.key-longer', difficulty: 3, make(random, t) {
    const n = random.of([32, 40, 48, 56]), more = random.int(3, 6), answer = 2 ** more;
    const [one, two] = wrongs(random, answer, [more, 2 * more, answer / 2], 1, 2 * answer);
    return { task: t('task.key-longer', { n: String(n), more: String(n + more) }), answer: t('hours', { count: String(answer) }), wrong: [t('hours', { count: String(one) }), t('hours', { count: String(two) })], solution: `${n + more} − ${n} = ${more} ⇒ ${Array(more).fill(2).join(' · ')} = 2^{${more}} = ${answer}` };
  } },
  { id: 'calc.security-level', difficulty: 4, make(random, t) {
    const [keys, exact, bits] = random.of(/** @type {[string, string, number][]} */ ([
      ['60', '2^{6} = 64', 6], ['250', '2^{8} = 256', 8], ['1000', '2^{10} = 1024', 10], ['4000', '2^{12} = 4096', 12],
      ['10^{6}', '2^{20} = 1024 · 1024', 20], ['10^{9}', '2^{30} = 1024^{3}', 30], ['10^{12}', '2^{40} = 1024^{4}', 40],
    ]));
    const [one, two] = wrongs(random, bits, bits < 20 ? [bits - 2, bits + 2, bits + 4] : [bits - 10, bits + 10, bits / 2], 1, 60);
    return { task: t('task.security-level'), formula: keys, answer: t('bits', { count: String(bits) }), wrong: [t('bits', { count: String(one) }), t('bits', { count: String(two) })], solution: `${exact} ≈ ${keys}` };
  } },
  { id: 'calc.availability', difficulty: 2, make(random, t) {
    const total = random.of([200, 300, 400, 500]), percent = random.int(1, 10), down = total / 100 * percent;
    const [one, two] = wrongs(random, 100 - percent, [100 - down, percent], 1, 99);
    return { task: t('task.availability', { total: String(total), down: String(down) }), answer: `${100 - percent} %`, wrong: [`${one} %`, `${two} %`], solution: `(${total} − ${down}) : ${total} = ${100 - percent} %` };
  } },
];
