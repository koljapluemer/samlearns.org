import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import katex from 'katex';
import { parse } from 'yaml';
import { translator } from '../../lib/i18n/core.mjs';
import { Random, gcd, generators, inverse, mod, power } from './generators.mjs';
import { deckGraph, graphOf } from './graph.mjs';
import { beginner as newcomer, choose, replay, survey, take } from './learner.mjs';
import { blanks, tex } from './text.mjs';

const catalogs = Object.fromEntries(['en', 'de'].map(locale => [locale, parse(readFileSync(new URL(`./messages/${locale}.yml`, import.meta.url), 'utf8'))]));
const t = translator('en', catalogs);
// The content: cards, explanations and edges are the deck dataset's files.
const deck = name => JSON.parse(readFileSync(new URL(`../../datasets/it-security-deck/files/${name}.json`, import.meta.url), 'utf8'));
const cards = deck('cards');
const explanations = deck('explanations');
const graph = deckGraph(cards, deck('graph'));
const MINUTE = 60_000, DAY = 1440 * MINUTE;
const start = Date.UTC(2026, 0, 1);
/** Repeatable random numbers. @param {number} seed */
const seeded = seed => () => {
  seed = seed + 0x6D2B79F5 | 0;
  let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
  value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
  return ((value ^ value >>> 14) >>> 0) / 4294967296;
};
const event = (node, score, at) => ({ at: start + at, score, data: { node } });
const status = (events, id, at = MINUTE) => survey(graph, replay(graph, events), new Date(start + at)).get(id).status;

test('every card has a blank in both languages, as many in each', () => {
  for (const { id, text: { de, en } } of cards) {
    const counts = [de, en].map(text => blanks(text).length);
    assert.ok(counts[0] > 0 && counts[0] === counts[1], id);
  }
});

test('every calculation has an explanation, and no explanation is left over', () => {
  for (const { id } of generators) assert.ok(explanations[id], id);
  for (const [id, { de, en }] of Object.entries(explanations)) {
    assert.ok(graph.nodes.has(id), id);
    assert.equal(de.split('\n').length, en.split('\n').length, id);
  }
});

test('KaTeX takes every formula without complaint', () => {
  const set = (formula, where) => {
    for (const revealed of [false, true]) assert.doesNotThrow(() => katex.renderToString(tex(formula, revealed), { strict: 'error' }), `${where}: ${formula}`);
  };
  const setAll = (text, where) => {
    assert.equal(text.split('$').length % 2, 1, `${where}: a formula stays open`);
    for (const [, formula] of text.matchAll(/\$(.+?)\$/gu)) set(formula, where);
    // Whatever is raised has to be inside a formula.
    assert.doesNotMatch(text.replace(/\$.+?\$/gu, ''), /[\^≡·]/u, where);
  };
  for (const { id, text: { de, en } } of cards) for (const text of [de, en]) setAll(text, id);
  for (const [id, { de, en }] of Object.entries(explanations)) for (const text of [de, en]) setAll(text, id);
  const random = new Random(seeded(5));
  for (const locale of ['en', 'de']) for (const { id, make } of generators) for (let round = 0; round < 10; round++) {
    const { task, formula, solution } = make(random, translator(locale, catalogs));
    setAll(task, id);
    if (formula) set(formula, id);
    set(solution, id);
  }
});

test('formulas become TeX', () => {
  assert.equal(tex('(3 · 4) mod 5'), '(3 \\cdot  4) \\bmod 5');
  assert.equal(tex('a ≡ b mod n'), 'a ≡ b\\pmod{n}');
  assert.equal(tex('ggT(a, 26) = 1'), '\\operatorname{ggT}(a, 26) = 1');
  assert.equal(tex('ggT(9, 6) = 3, x = 2'), '\\operatorname{ggT}(9, 6) = 3,\\quad x = 2');
  assert.doesNotMatch(tex('c ≡ [[m + k]] mod 26'), /m \+ k/u);
  assert.match(tex('c ≡ [[m + k]] mod 26', true), /m \+ k.*pmod\{26\}/u);
});

test('every calculation has one answer and two others, and its solution ends in the answer', () => {
  const random = new Random(seeded(1));
  for (const { id, make } of generators) for (let round = 0; round < 500; round++) {
    const { task, answer, wrong, solution, formula = '' } = make(random, t);
    const shown = `${id}: ${task} ${formula} → ${answer} / ${wrong}`;
    assert.equal(new Set([answer, ...wrong]).size, 3, shown);
    for (const text of [task, formula, answer, solution, ...wrong]) assert.doesNotMatch(text, /undefined|NaN|\{\$|\d\.\d/u, shown);
    assert.ok(solution.includes(answer.split(' ')[0]), `${shown} / ${solution}`);
  }
});

test('answers hold when worked out again from the question', () => {
  const random = new Random(seeded(2));
  const number = text => Number(text.replace('−', '-'));
  /** What an expression such as `(3 · 4^{−1}) mod 7` comes to. */
  const work = formula => {
    const [, expression, modulus] = /^(.+) mod (\d+)$/u.exec(formula);
    const n = Number(modulus);
    const code = expression.replace(/(\d+)\^\{−1\}/gu, (_, a) => inverse(Number(a), n)).replace(/(\d+)\^\{(\d+)\}/gu, (_, a, k) => power(Number(a), Number(k), n))
      .replaceAll('·', '*').replaceAll('−', '-');
    assert.match(code, /^[\d\s()*+-]+$/u);
    return mod(Function(`return ${code}`)(), n);
  };
  const numbers = text => (text.match(/−?\d+/gu) ?? []).map(number);
  const code = letter => letter.charCodeAt(0) - 65;
  /** Right for exactly one of the options? */
  const rules = {
    'calc.congruent': ({ task }, x) => { const [a, n] = numbers(task); return mod(x - a, n) === 0; },
    'calc.gcd': ({ formula }, x) => gcd(...numbers(formula)) === x,
    'calc.gcd-euclid': ({ formula }, x) => gcd(...numbers(formula)) === x,
    'calc.gcd-step': ({ formula }, x) => { const [a, b] = numbers(formula); return a % b === x; },
    'calc.inverse-exists': ({ task }, x) => gcd(x, numbers(task)[0]) === 1,
    'calc.inverse-read': ({ task }, x) => { const [a, n] = numbers(task); return mod(a * x, n) === 1; },
    'calc.inverse-extended': ({ task }, x) => { const [a, n] = numbers(task); return mod(a * x, n) === 1; },
    'calc.solve': ({ formula }, x) => { const [a, b, n] = numbers(formula); return mod(a * x, n) === b; },
    'calc.letter': ({ formula }, x) => code(formula) === x,
    'calc.caesar-encrypt': ({ task, formula }, _, option) => mod(code(formula) + numbers(task)[0], 26) === code(option),
    'calc.caesar-decrypt': ({ task, formula }, _, option) => mod(code(formula.at(-1)) - numbers(task)[0], 26) === code(option),
    'calc.caesar-key': ({ formula }, x) => mod(code(formula) + x, 26) === code(formula.at(-1)),
    'calc.caesar-frequency': ({ task }, x) => mod(4 + x, 26) === code(/is ([A-Z])\./u.exec(task)[1]),
    'calc.affine-encrypt': ({ task, formula }, x) => { const [a, b] = numbers(task); return mod(a * numbers(formula)[0] + b, 26) === x; },
    'calc.affine-letter': ({ task, formula }, _, option) => { const [a, b] = numbers(task); return mod(a * code(formula) + b, 26) === code(option); },
    'calc.affine-key-valid': (_, x) => gcd(x, 26) === 1,
    'calc.affine-decrypt': ({ task, formula }, x) => { const [a, b] = numbers(task); return mod(a * x + b, 26) === numbers(formula)[0]; },
    'calc.affine-find-b': ({ formula }, x) => code(formula.at(-1)) === x,
    'calc.affine-find-a': ({ formula }, x) => { const [, b, , c] = numbers(formula); return mod(x + b, 26) === c; },
    'calc.affine-break': ({ formula }, x) => { const [m, c, o, e] = numbers(formula); return mod(x * (o - m), 26) === mod(e - c, 26); },
    'calc.key-count': ({ task }, x) => 2 ** numbers(task)[0] === x,
    'calc.key-longer': ({ task }, x) => { const [n, more] = numbers(task.replace('-bit', ' bit')); return 2 ** (more - n) === x; },
    'calc.security-level': ({ formula }, x) => { const [a, k] = numbers(formula); return Math.round(Math.log2(k ? a ** k : a)) === x; },
    'calc.availability': ({ task }, x) => { const [total, down] = numbers(task); return 100 * (total - down) / total === x; },
  };
  for (const { id, make } of generators) for (let round = 0; round < 300; round++) {
    const question = make(random, t);
    const right = [question.answer, ...question.wrong].map(option => rules[id]
      ? rules[id](question, number(option.split(' ')[0]), option)
      : work(question.formula) === number(option));
    assert.deepEqual(right, [true, false, false], `${id}: ${JSON.stringify(question)}`);
  }
});

test('the graph has no loose ends, and refuses circles and unknown exercises', () => {
  assert.equal(graph.nodes.size, cards.length + generators.length);
  const [a, b] = [...graph.nodes.values()];
  assert.throws(() => graphOf([a, b], [{ from: a.id, to: b.id, type: 'blocks' }, { from: b.id, to: a.id, type: 'supports' }]), /circle/u);
  assert.throws(() => graphOf([a], [{ from: 'nowhere', to: a.id, type: 'blocks' }]), /Unknown/u);
});

test('an exercise is blocked until what blocks it is solid, and again when that slips', () => {
  assert.equal(status([], 'mod.definition'), 'new');
  assert.equal(status([], 'calc.reduce'), 'blocked');
  const known = [event('mod.definition', 1, 0)];
  assert.equal(status(known, 'calc.reduce'), 'new');
  assert.equal(status([event('mod.definition', -2, 0)], 'calc.reduce'), 'blocked');
  const practised = [...known, ...[1, 2, 3].map(step => event('calc.reduce', 1, step * MINUTE))];
  assert.equal(status(practised.slice(0, 2), 'calc.negative'), 'blocked', 'once right may be a guess');
  assert.equal(status(practised.slice(0, 3), 'calc.negative'), 'new', 'twice shows that it is understood');
  assert.equal(status(practised.slice(0, 3), 'calc.reduce', 4 * MINUTE), 'resting', 'and it stops coming up');
  assert.equal(status(practised, 'calc.negative'), 'new');
  assert.equal(status([...practised, event('calc.reduce', -1, 4 * MINUTE)], 'calc.negative'), 'blocked');
});

test('results change what is expected of an exercise and of its neighbours', () => {
  const expected = (events, id) => survey(graph, replay(graph, events), new Date(start + MINUTE)).get(id).expected;
  const before = expected([], 'calc.subtract');
  assert.ok(expected([event('calc.negative', 1, 0)], 'calc.subtract') > before);
  assert.ok(expected([event('calc.negative', -1, 0)], 'calc.subtract') < before);
  assert.ok(expected([event('mono.common', 1, 0)], 'mono.common') > expected([], 'mono.common') + 0.1, 'a term is hardest the first time');
  assert.ok(expected([event('mono.common', -2, 0)], 'mono.common') > expected([], 'mono.common') - 0.2, 'whoever fails has seen the answer');
  assert.ok(expected([event('calc.subtract', -1, 0)], 'calc.negative') < expected([], 'calc.negative'), 'the cause may lie below');
});

/** Practises for some days with a learner who can do exercises up to about `ability`, and learns by doing. */
function simulate(ability, days, perDay, seed) {
  const random = seeded(seed);
  const learner = newcomer();
  let count = 0;
  const practice = new Map();
  let right = 0;
  for (let day = 0; day < days; day++) for (let step = 0; step < perDay; step++) {
    const at = day * DAY + step * MINUTE / 3;
    const { node } = choose(graph, learner, new Date(start + at), random);
    assert.notEqual(survey(graph, learner, new Date(start + at)).get(node.id).status, 'blocked');
    assert.ok(!learner.recent.includes(node.id), `${node.id} came back too soon`);
    const done = practice.get(node.id) ?? 0;
    practice.set(node.id, done + 1);
    const chance = 1 / (1 + Math.exp(node.difficulty - ability - 0.6 * done));
    const well = random() < (node.kind === 'card' ? chance : 1 / 3 + 2 / 3 * chance);
    if (well) right++;
    count++;
    take(graph, learner, event(node.id, well ? 1 : node.kind === 'card' ? -2 : -1, at));
  }
  return { practice, share: right / count };
}

test('a strong learner gets to the end, a beginner is kept to what works', () => {
  const strong = simulate(5, 10, 60, 3);
  const beginner = simulate(1, 3, 40, 4);
  assert.ok(strong.practice.has('calc.affine-break'), 'reached the last exercise');
  assert.ok(strong.practice.size > 0.9 * graph.nodes.size, `met ${strong.practice.size} of ${graph.nodes.size}`);
  assert.ok(!beginner.practice.has('calc.affine-break'));
  assert.ok(beginner.share > 0.55 && beginner.share < 0.95, `a beginner succeeds in ${beginner.share}`);
  for (const { practice } of [strong, beginner]) {
    const kinds = [...practice].reduce((sums, [id, count]) => ({ ...sums, [graph.nodes.get(id).kind]: (sums[graph.nodes.get(id).kind] ?? 0) + count }), {});
    assert.ok(kinds.card > 20 && kinds.calculation > 20, JSON.stringify(kinds));
  }
});
