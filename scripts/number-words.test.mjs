import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { sources } from './number-words/audio.mjs';
import { fileOf, serialize } from './number-words/build.mjs';
import { languages, samples } from './number-words/languages.mjs';
import { spoken } from './number-words/spoken.mjs';
import { KNOWN, deckOf, evidence, isRight, isSettled, next, numberKnown, replay } from '../src/views/number-words/model.mjs';
import { tilesFor } from '../src/views/number-words/tiles.mjs';

/** @type {Record<string, string[]>} */
const cldr = JSON.parse(readFileSync(new URL('number-words/cldr.json', import.meta.url), 'utf8'));
const all = { ...languages, fra: samples.fra, hin: () => samples.hin(cldr.hin) };
const decks = Object.fromEntries(Object.entries(all).map(([code, build]) => [code, deckOf(build())]));
const start = Date.UTC(2026, 0, 1);
const MINUTE = 60_000, DAY = 1440 * MINUTE;
/** @param {number} n @param {import('../src/views/number-words/model.mjs').Answer} answer @param {number} at ms after the start @param {import('../src/views/number-words/model.mjs').Task} [task] */
const event = (n, answer, at, task = 'read') => ({ at: new Date(start + at).toISOString(), data: { dataset: 'd', task, n, answer } });
/** @param {string} code @param {number} n */
const tokens = (code, n) => decks[code].numbers.get(n)?.tokens ?? [];
const sorted = (/** @type {{ known: string[], missed: string[] }} */ { known, missed }) => ({ known: known.sort(), missed: missed.sort() });

test('the datasets are what the generator writes', () => {
  for (const [code, build] of Object.entries(languages)) assert.equal(readFileSync(fileOf(code), 'utf8'), serialize(build()), code);
});

test('every number is made of its tokens, and every part is used', () => {
  const bare = (/** @type {string} */ text) => text.replace(/[ -]/gu, '');
  for (const [code, build] of Object.entries(all)) {
    const { parts, numbers } = build();
    const ids = new Set(parts.map(({ id }) => id));
    assert.equal(ids.size, parts.length, code);
    assert.deepEqual(numbers.map(({ n }) => n), Array.from({ length: 101 }, (_, n) => n));
    assert.equal(new Set(numbers.map(({ text }) => text)).size, 101, code);
    for (const part of parts) {
      assert.ok(!part.like || ids.has(part.like), `${code} ${part.id}`);
      assert.ok(decks[code].withPart.get(part.id)?.length, `${code} ${part.id} is used`);
    }
    for (const { text, tokens: made, rule, also = [] } of numbers) {
      for (const form of [{ text, tokens: made }, ...also]) assert.equal(bare(form.text), bare(form.tokens.map(token => token.text).join('')), code);
      for (const id of [...made.map(({ part }) => part), ...rule ? [rule] : []]) assert.ok(ids.has(id), `${code} ${id}`);
    }
  }
});

test('the words agree with CLDR', () => {
  // CLDR writes a hamza that standard spelling leaves out, and has a feminine 11.
  const known = (/** @type {string} */ text) => text === 'إحدى عشر' ? 'أحد عشر' : text.replace('إثن', 'اثن');
  for (const code of ['vie', 'ita', 'fra', 'arb']) {
    assert.deepEqual([...decks[code].numbers.values()].map(({ text }) => text), cldr[code].map(text => code === 'arb' ? known(text) : text), code);
  }
});

test('regular languages have few parts, irregular ones one per number', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(decks).map(([code, { parts }]) => [code, parts.size])),
    { vie: 17, arz: 30, arb: 24, ita: 32, fra: 26, hin: 101 });
});

test('a wrong number tells which part was missed', () => {
  assert.deepEqual(sorted(evidence(decks.arz, 34, 34)), { known: ['30', '4', 'and'], missed: [] });
  assert.deepEqual(sorted(evidence(decks.arz, 34, 35)), { known: ['30', 'and'], missed: ['4'] });
  assert.deepEqual(sorted(evidence(decks.arz, 34, 74)), { known: ['4', 'and'], missed: ['30'] });
  assert.deepEqual(sorted(evidence(decks.arz, 34, 4)), { known: ['4'], missed: ['30'] });
  for (const code of ['vie', 'arz', 'arb']) assert.deepEqual(evidence(decks[code], 34, 43), { known: [], missed: [decks[code].numbers.get(34)?.rule] }, code);
  assert.deepEqual(sorted(evidence(decks.vie, 25, 5)), { known: ['5-after'], missed: ['2'] });
  assert.deepEqual(evidence(decks.arb, 14, 4), { known: ['4'], missed: ['teens'] });
  assert.deepEqual(evidence(decks.arz, 34, 304), { known: [], missed: [] });
  assert.deepEqual(evidence(decks.arz, 34, null), { known: [], missed: [] });
});

test('wrong tiles tell which part was missed', () => {
  const [four, and, thirty] = tokens('arz', 34);
  assert.deepEqual(sorted(evidence(decks.arz, 34, [thirty, and, four])), { known: ['30', '4'], missed: ['and'] });
  assert.deepEqual(sorted(evidence(decks.arz, 34, [four, thirty])), { known: ['30', '4'], missed: ['and'] });
  assert.deepEqual(sorted(evidence(decks.arz, 34, [tokens('arz', 5)[0], and, thirty])), { known: ['30'], missed: ['4'] });
  // venti + uno: both words right, but the vowel stays.
  assert.deepEqual(sorted(evidence(decks.ita, 21, [...tokens('ita', 20), ...tokens('ita', 1)])), { known: ['1', '20'], missed: ['elide'] });
  // Vietnamese 24 is also said with the plain word for 4.
  const plain = [...tokens('vie', 20), ...tokens('vie', 4)];
  assert.ok(isRight(decks.vie, 24, plain));
  assert.deepEqual(sorted(evidence(decks.vie, 24, plain)), { known: ['2', '4', 'tens'], missed: [] });
});

test('practising some numbers teaches others that were never shown', () => {
  const events = [1, 2, 3].flatMap(day => [31, 42, 53, 34].map((n, i) => event(n, n, day * DAY + i * MINUTE)));
  const { arz, hin } = decks;
  const now = new Date(start + 3 * DAY + 10 * MINUTE);
  const progress = replay(events, arz, 'd');
  for (const n of [33, 44, 51, 32]) assert.ok(numberKnown(arz, progress, 'read', n, now) > KNOWN, String(n));
  for (const n of [35, 61, 60]) assert.ok(numberKnown(arz, progress, 'read', n, now) < 0.5, String(n));
  assert.ok(numberKnown(arz, progress, 'say', 33, now) < 0.5, 'reading is not saying');
  const irregular = replay(events, hin, 'd');
  assert.ok(numberKnown(hin, irregular, 'read', 33, now) < 0.5);
  assert.equal(replay(events, arz, 'other').cards.size, 0);
});

test('repeats within a day add nothing to a settled part', () => {
  const once = replay([event(3, 3, 0), event(3, 3, 11 * MINUTE)], decks.arz, 'd');
  const often = replay([event(3, 3, 0), event(3, 3, 11 * MINUTE), ...[31, 32, 33, 43].map((_, i) => event(3, 3, (20 + i) * MINUTE))], decks.arz, 'd');
  assert.deepEqual(often.cards.get('read/3'), once.cards.get('read/3'));
});

test('a rule is settled only once it worked on different numbers', () => {
  const same = replay([0, 1, 2, 3].map(day => event(34, 34, day * DAY)), decks.arz, 'd');
  assert.ok(!isSettled(decks.arz, same, 'read', 'and'));
  assert.ok(isSettled(decks.arz, same, 'read', '4'));
  const different = replay([34, 45, 56, 67].map((n, day) => event(n, n, day * DAY)), decks.arz, 'd');
  assert.ok(isSettled(decks.arz, different, 'read', 'and'));
});

test('an unexplained miss counts against the least known part', () => {
  const learnt = [0, 1, 2].map(day => event(4, 4, day * DAY));
  const progress = replay([...learnt, event(34, null, 2 * DAY + MINUTE)], decks.arz, 'd');
  assert.deepEqual([...progress.cards.keys()], ['read/4', 'read/30']);
});

test('a number missed again although its parts are known gets its own card', () => {
  const learnt = [1, 2, 3].flatMap(day => [31, 42, 53, 34].map((n, i) => event(n, n, day * DAY + i * MINUTE)));
  const misses = [10, 20].map(minutes => event(33, 32, 3 * DAY + minutes * MINUTE));
  const one = replay([...learnt, misses[0]], decks.arz, 'd');
  assert.ok(!one.cards.has('read/=33'));
  // The first miss counts against 3; once 3 is back, a second one counts against 33.
  const relearnt = [11, 25].map(minutes => event(3, 3, 3 * DAY + minutes * MINUTE));
  const two = replay([...learnt, misses[0], ...relearnt, event(33, 32, 3 * DAY + 40 * MINUTE)], decks.arz, 'd');
  assert.ok(two.cards.has('read/=33'));
  const now = new Date(start + 3 * DAY + 41 * MINUTE);
  assert.ok(numberKnown(decks.arz, two, 'read', 33, now) < KNOWN);
  assert.ok(numberKnown(decks.arz, two, 'read', 43, now) > KNOWN, '3 itself is not blamed again');
});

/** A learner who recalls what they were shown, over daily sessions. @param {string} code @param {number} days */
function course(code, days) {
  const deck = decks[code];
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  /** @type {ReturnType<typeof event>[]} */
  const events = [];
  /** @type {import('../src/views/number-words/model.mjs').Choice[]} */
  const choices = [];
  for (let day = 0; day < days; day++) {
    for (let i = 0; i < 40; i++) {
      const at = day * DAY + i * MINUTE / 6;
      const progress = replay(events, deck, 'd');
      const recent = choices.slice(-2).map(({ n }) => n);
      const choice = next(deck, progress, { recent, now: new Date(start + at), random });
      assert.ok(!recent.includes(choice.n), 'not the same number again');
      assert.ok(choice.fresh.length <= 1, 'one new part at a time');
      choices.push(choice);
      const wrong = random() < 0.1;
      events.push(event(choice.n, wrong ? null : choice.task === 'say' ? tokens(code, choice.n) : choice.n, at, choice.task));
    }
  }
  return { deck, choices, progress: replay(events, deck, 'd'), now: new Date(start + (days - 1) * DAY + 10 * MINUTE) };
}

test('regular numbers come several times faster than irregular ones', () => {
  const readable = (/** @type {string} */ code) => {
    const { deck, progress, now } = course(code, 4);
    return [...deck.numbers.keys()].filter(n => numberKnown(deck, progress, 'read', n, now) > 0.7).length;
  };
  const irregular = readable('hin');
  for (const code of ['vie', 'arz', 'arb', 'ita', 'fra']) {
    const count = readable(code);
    if (process.env.VERBOSE) console.log(code, count, 'hin', irregular);
    assert.ok(count >= 3 * irregular, `${code}: ${count} readable, Hindi ${irregular}`);
  }
});

test('one slip on known parts blames none of them, and is asked again', () => {
  const learnt = [1, 2, 3].flatMap(day => [31, 42, 53, 34].map((n, i) => event(n, n, day * DAY + i * MINUTE)));
  const before = replay(learnt, decks.arz, 'd');
  const slip = [...learnt, event(33, null, 3 * DAY + 10 * MINUTE)];
  const after = replay(slip, decks.arz, 'd');
  assert.deepEqual(after.cards, before.cards);
  const now = new Date(start + 3 * DAY + 11 * MINUTE);
  assert.equal(next(decks.arz, after, { recent: [34], now }).n, 33);
  const again = replay([...slip, event(33, null, 3 * DAY + 11 * MINUTE)], decks.arz, 'd');
  assert.ok(again.cards.has('read/=33'));
  assert.equal(replay([...slip, event(33, 33, 3 * DAY + 11 * MINUTE)], decks.arz, 'd').strikes.size, 0);
});

test('an irregular language is learned number by number', () => {
  const { deck, progress } = course('hin', 7);
  assert.deepEqual([...progress.cards.keys()].filter(key => key.startsWith('read/')).length, [...progress.seen].filter(key => key.startsWith('read/')).length);
  assert.ok(progress.cards.size > 20 && deck.parts.size === 101);
});

test('tiles hold the number, repeats included, and close mistakes', () => {
  for (const [code, deck] of Object.entries(decks)) {
    for (const [n, { tokens: own }] of deck.numbers) {
      const tiles = tilesFor(deck, n);
      const left = [...tiles];
      for (const token of own) {
        const index = left.findIndex(({ part, text }) => part === token.part && text === token.text);
        assert.ok(index >= 0, `${code} ${n}`);
        left.splice(index, 1);
      }
      assert.equal(left.length, 4);
      assert.equal(new Set([...own, ...left].map(({ text }) => text)).size, new Set(own.map(({ text }) => text)).size + 4, `${code} ${n}: no tile looks like another`);
    }
  }
  const texts = (/** @type {string} */ code, /** @type {number} */ n) => tilesFor(decks[code], n).map(({ text }) => text);
  assert.equal(texts('vie', 33).filter(text => text === 'ba').length, 2);
  assert.ok(texts('vie', 25).includes('năm'));
  assert.ok(texts('ita', 21).includes('venti'));
  assert.ok(texts('arz', 3).includes('تلاتين'));
});

test('every voice says every number', () => {
  for (const [code, { voices }] of Object.entries(sources)) {
    const files = new URL(`../src/datasets/number-audio-${code}/files/`, import.meta.url);
    assert.deepEqual(JSON.parse(readFileSync(new URL('voices.json', files), 'utf8')), { voices: Object.keys(voices) });
    for (const voice of Object.keys(voices)) {
      assert.deepEqual(readdirSync(new URL(`audio/${voice}/`, files)).sort(), Array.from({ length: 101 }, (_, n) => `${n}.mp3`).sort(), `${code} ${voice}`);
    }
  }
});

test('Arabic is spoken with its vowels, and is otherwise the written word', () => {
  // Doubled and vowelled spellings aside, Egyptian 13 is said with a shorter first vowel than it is written.
  const bare = (/** @type {string} */ text) => text.replace(/[\u064b-\u0652 ]/gu, '');
  for (const code of ['arz', 'arb']) {
    for (const entry of decks[code].numbers.values()) {
      if (code === 'arz' && entry.n === 13) continue;
      assert.equal(bare(spoken(code, entry)), bare(entry.text), `${code} ${entry.n}`);
    }
  }
});
