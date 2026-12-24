import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { serialize, snapshotOf } from './currency-conversion/rates.mjs';
import { LEVELS, SIZES, amountFor, answers, errorOf, lean, levelOf, liveRates, magnitudeSlip, nextDirection, parseAmount, place, quote, rateKnown, ruleOfThumb, scoreOf } from '../src/views/currency-conversion/model.mjs';
import { snapshot } from '../src/views/currency-conversion/rates.mjs';

/** A random source that repeats the given numbers. @param {number[]} values */
const sequence = (...values) => { let index = 0; return () => values[index++ % values.length]; };
/** An answer's event. @param {number} factor the estimate as a multiple of the exact value */
const event = (factor, level = 1, from = 'TRY', to = 'EUR') => ({ score: scoreOf(factor - 1), data: { from, to, amount: 100, rate: 0.02, guess: 2 * factor, level } });

test('the rates the view carries are what the script writes, and cover the common currencies', () => {
  assert.equal(readFileSync(new URL('../src/views/currency-conversion/rates.mjs', import.meta.url), 'utf8'), serialize(snapshot));
  assert.match(snapshot.date, /^\d{4}-\d\d-\d\d$/);
  assert.equal(snapshot.rates.EUR, 1);
  for (const code of ['USD', 'GBP', 'TRY', 'EGP', 'JPY', 'VND', 'XOF']) assert.ok(snapshot.rates[code] > 0, code);
  for (const [code, rate] of Object.entries(snapshot.rates)) assert.ok(/^[A-Z]{3}$/.test(code) && Number.isFinite(rate) && rate > 0, code);
});

test('a snapshot keeps money people pay with', () => {
  const currencies = ['USD', 'TRY', 'BTC', 'XAU', 'XOF', 'CNH', 'GGP'].map(code => ({ iso_code: code, type: code === 'BTC' ? 'crypto' : 'currency' }));
  const quotes = [...Array.from({ length: 100 }, (_, index) => ({ date: '2026-01-02', quote: 'USD', rate: 1 + index / 1000 })),
    ...['TRY', 'BTC', 'XAU', 'XOF', 'CNH', 'GGP'].map(quote => ({ date: '2026-01-05', quote, rate: 2 })), { date: '2026-01-05', quote: 'TRY', rate: NaN }];
  const kept = snapshotOf(currencies, quotes);
  assert.deepEqual(Object.keys(kept.rates), ['EUR', 'TRY', 'USD', 'XOF']);
  assert.equal(kept.date, '2026-01-05');
  assert.throws(() => snapshotOf(currencies, quotes.slice(0, 50)), /Only 50 rates/);
});

test('newer rates replace the carried ones, for the currencies the view knows', () => {
  const known = { date: '2026-01-05', rates: { EUR: 1, USD: 1.1, TRY: 50, EGP: 55 } };
  const answer = [{ date: '2026-02-01', quote: 'USD', rate: 1.2 }, { date: '2026-02-02', quote: 'TRY', rate: 60 }, { date: '2026-02-02', quote: 'BTC', rate: 0.00001 }, { date: '2026-02-02', quote: 'EGP', rate: -1 }];
  assert.deepEqual(liveRates(answer, known), { date: '2026-02-02', rates: { EUR: 1, USD: 1.2, TRY: 60, EGP: 55 } });
  assert.equal(liveRates([], known), undefined);
  assert.equal(liveRates({ rates: {} }, known), undefined);
  assert.equal(liveRates(answer.slice(0, 1), known), undefined, 'too few');
  assert.equal(liveRates(answer.map(entry => ({ ...entry, date: '2025-12-01' })), known), undefined, 'older than what is carried');
  assert.equal(liveRates([null, 'x', { quote: 'USD' }], known), undefined);
});

test('a pair is quoted as one unit of the dearer currency', () => {
  const rates = { EUR: 1, TRY: 55, GBP: 0.8 };
  assert.deepEqual(quote(rates, 'EUR', 'TRY'), { one: 'EUR', many: 'TRY', rate: 55 });
  assert.deepEqual(quote(rates, 'TRY', 'EUR'), { one: 'EUR', many: 'TRY', rate: 55 });
  assert.deepEqual(quote(rates, 'EUR', 'GBP'), { one: 'GBP', many: 'EUR', rate: 1.25 });
});

test('amounts are worth what the size says and have as many digits as the level', () => {
  for (const [size, [low, high]] of Object.entries(SIZES)) for (const perEuro of [0.33, 1, 55, 27_000]) for (let level = 1; level <= LEVELS; level++) {
    for (const chance of [0, 0.3, 0.77, 0.999]) {
      const amount = amountFor(() => chance, { perEuro, size: /** @type {import('../src/views/currency-conversion/model.mjs').Size} */ (size), level });
      const worth = amount / perEuro;
      assert.ok(worth >= low * 0.5 && worth <= high * 1.5, `${size} ${perEuro} ${amount}`);
      assert.equal(Math.round(amount * 100) / 100, amount, 'no more than cents');
      if (amount >= 1) assert.equal(Number(amount.toPrecision(level)), amount, `${amount} at level ${level}`);
    }
  }
  assert.equal(amountFor(sequence(0.5, 0.5, 0.9), { perEuro: 1, size: 'everyday', level: 1, avoid: 10 }), 100, 'not the same amount twice');
  assert.equal(amountFor(() => 0.5, { perEuro: 1, size: 'everyday', level: 1, avoid: 10 }), 10, 'unless chance insists');
});

test('what was typed is read as a number in either notation', () => {
  /** @type {[string, string, number | null][]} */
  const cases = [
    ['40', '.', 40], ['2.5', '.', 2.5], ['2,5', '.', 2.5], ['2.5', ',', 2.5], ['2,5', ',', 2.5], ['.5', '.', 0.5], [',5', ',', 0.5], ['0,125', '.', 0.125],
    ['1,234', '.', 1234], ['1.234', '.', 1.234], ['1.234', ',', 1234], ['1,234', ',', 1.234], ['1,234.5', ',', 1234.5], ['1.234,5', '.', 1234.5],
    ['1,234,567', ',', 1234567], ['1.234.567', '.', 1234567], ['12 500', '.', 12500], ['12’500', '.', 12500], [' 7 ', '.', 7], ['1234,567', '.', 1234.567], ['0', '.', 0],
    ['', '.', null], ['abc', '.', null], ['-5', '.', null], ['1.2.3,4,5', '.', null], ['1e3', '.', null], ['.', '.', null],
  ];
  for (const [text, decimal, value] of cases) assert.equal(parseAmount(text, decimal), value, `${text} with ${decimal}`);
});

test('an estimate is graded by how close it is', () => {
  /** @type {[number, number][]} */
  const cases = [[100, 2], [103, 2], [97, 2], [104, 1], [110, 1], [90, 1], [89, -1], [125, -1], [75, -1], [126, -2], [50, -2], [1000, -2], [0, -2]];
  for (const [guess, score] of cases) assert.equal(scoreOf(errorOf(guess, 100)), score, String(guess));
});

test('the right digits at the wrong size are told apart from a miss', () => {
  assert.equal(magnitudeSlip(1000, 100), 1);
  assert.equal(magnitudeSlip(9.5, 100), -1);
  assert.equal(magnitudeSlip(1.05, 100), -2);
  assert.equal(magnitudeSlip(105, 100), 0);
  assert.equal(magnitudeSlip(300, 100), 0);
  assert.equal(magnitudeSlip(0, 100), 0);
});

test('the error scale treats half and double alike and ends at its ends', () => {
  assert.equal(place(0), 0);
  assert.ok(Math.abs(place(0.25) + place(1 / 1.25 - 1)) < 1e-9);
  assert.equal(place(9), 1);
  assert.equal(place(-0.9), -1);
  assert.equal(place(-1), -1);
  assert.ok(place(0.1) > 0 && place(0.1) < place(0.25) && place(0.25) < 1);
});

test('a rule of thumb is the simplest number within three percent', () => {
  /** @type {[number, 'times' | 'divide' | 'same', number][]} */
  const cases = [[55.04, 'times', 55], [1 / 55.04, 'divide', 55], [1.0687, 'times', 1.1], [0.8367, 'divide', 1.2], [172.73, 'times', 170], [1.01, 'same', 1],
    [0.99, 'same', 1], [2.04, 'times', 2], [27_340, 'times', 27_000], [1.5, 'times', 1.5], [7.16, 'times', 7], [3.92, 'times', 4], [1.05, 'times', 1.05], [0.0411, 'divide', 25], [0.0421, 'divide', 24]];
  for (const [rate, op, factor] of cases) {
    assert.deepEqual(ruleOfThumb(rate), { op, factor }, String(rate));
    assert.ok(Math.abs((op === 'divide' ? 1 / factor : factor) / rate - 1) <= 0.031, String(rate));
  }
  for (const code of Object.keys(snapshot.rates)) {
    const { op, factor } = ruleOfThumb(snapshot.rates[code]);
    assert.ok(factor >= 1 && Math.abs((op === 'divide' ? 1 / factor : factor) / snapshot.rates[code] - 1) <= 0.031, code);
  }
});

test('answers are read back from events, and what is not an answer is left out', () => {
  const read = answers([event(1.1), { data: { from: 'TRY' } }, { data: null }, {}, { data: { ...event(1).data, amount: 0 } }, event(0.5, 2, 'EUR', 'TRY')]);
  assert.equal(read.length, 2);
  assert.ok(Math.abs(read[0].error - 0.1) < 1e-9);
  assert.deepEqual([read[0].score, read[1].score, read[1].from, read[1].level], [1, -2, 'EUR', 2]);
});

test('amounts get harder after close answers and easier after misses, for each direction on its own', () => {
  const close = (count, level) => Array.from({ length: count }, () => event(1.05, level));
  const missed = (count, level) => Array.from({ length: count }, () => event(2, level));
  assert.equal(levelOf([], 'TRY', 'EUR'), 1);
  assert.equal(levelOf(close(4, 1), 'TRY', 'EUR'), 1);
  assert.equal(levelOf(close(5, 1), 'TRY', 'EUR'), 2);
  assert.equal(levelOf(close(5, 1), 'EUR', 'TRY'), 1, 'the other direction starts on its own');
  assert.equal(levelOf([...missed(1, 1), ...close(4, 1)], 'TRY', 'EUR'), 2, 'four out of five');
  assert.equal(levelOf([...missed(2, 1), ...close(3, 1)], 'TRY', 'EUR'), 1);
  assert.equal(levelOf([...close(5, 1), ...close(5, 2)], 'TRY', 'EUR'), 3);
  assert.equal(levelOf([...close(5, 1), ...close(5, 2), ...close(9, 3)], 'TRY', 'EUR'), 3, 'no further');
  assert.equal(levelOf([...close(5, 1), ...missed(3, 2)], 'TRY', 'EUR'), 2);
  assert.equal(levelOf([...close(5, 1), ...close(1, 2), ...missed(3, 2)], 'TRY', 'EUR'), 1, 'three misses out of four');
  assert.equal(levelOf(missed(9, 1), 'TRY', 'EUR'), 1);
  assert.equal(levelOf([...close(5, 1), ...close(5, 1)], 'TRY', 'EUR'), 2, 'answers at another level than the current one do not count');
});

test('a lean needs enough answers that mostly agree', () => {
  assert.equal(lean([0.1, 0.1, 0.1, 0.1, 0.1]), 0, 'too few');
  assert.ok(Math.abs(lean([0.1, 0.12, 0.08, 0.1, 0.2, 0.1]) - 0.1) < 1e-9);
  assert.ok(Math.abs(lean([-0.1, -0.12, -0.08, -0.1, -0.2, -0.1, 0.3]) + 0.1) < 1e-9);
  assert.equal(lean([0.1, -0.1, 0.1, -0.1, 0.1, -0.1]), 0);
  assert.equal(lean([0.02, 0.03, 0.01, 0.04, 0.02, 0.03]), 0, 'small');
  assert.equal(lean([...Array(12).fill(0.2), ...Array(12).fill(0.01)]), 0, 'only the recent ones');
});

test('the direction is the chosen one, or by chance without long runs', () => {
  assert.equal(nextDirection(() => 0, 'home', ['away', 'away', 'away']), 'home');
  assert.equal(nextDirection(() => 0.9, 'away', []), 'away');
  assert.equal(nextDirection(() => 0.1, 'both', []), 'home');
  assert.equal(nextDirection(() => 0.9, 'both', ['home', 'home']), 'away');
  assert.equal(nextDirection(() => 0.1, 'both', ['home', 'home', 'home']), 'away');
  assert.equal(nextDirection(() => 0.9, 'both', ['home', 'away', 'away', 'away']), 'home');
});

test('the rate is hidden after a run of close answers, and comes back after misses without it', () => {
  const close = () => event(1.05), miss = () => event(2), other = () => event(1.05, 1, 'EUR', 'TRY');
  const peeked = factor => ({ ...event(factor), data: { ...event(factor).data, peeked: true } });
  const known = (...events) => rateKnown(events, 'EUR', 'TRY');
  assert.equal(known(), false);
  assert.equal(known(close(), close()), false);
  assert.equal(known(close(), close(), close()), true);
  assert.equal(known(close(), other(), close()), true, 'both directions count');
  assert.equal(rateKnown([close(), close(), close()], 'TRY', 'EUR'), true, 'in either order');
  assert.equal(rateKnown([close(), close(), close()], 'EUR', 'USD'), false, 'another pair starts on its own');
  assert.equal(known(close(), close(), miss(), close(), close()), false, 'in a row');
  assert.equal(known(close(), close(), close(), miss()), true, 'one miss is a slip');
  assert.equal(known(close(), close(), close(), miss(), close(), miss()), true);
  assert.equal(known(close(), close(), close(), miss(), miss()), false);
  assert.equal(known(close(), close(), close(), miss(), miss(), close(), close(), close()), true, 'and is earned again');
  assert.equal(known(close(), close(), close(), miss(), peeked(2), miss()), true, 'a looked-up rate says nothing');
  assert.equal(known(close(), close(), peeked(1), close()), false);
});
