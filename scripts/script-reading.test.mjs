import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { draw, isStruggling, letterEvidence, nextUnseen, replay, solidLetters } from '../src/views/script-reading/scheduler.mjs';

const start = Date.UTC(2026, 0, 1);
const MINUTE = 60_000;
/** @param {number} minutes */
const at = minutes => new Date(start + minutes * MINUTE);
/** @param {string[]} texts */
const deck = (...texts) => new Map(texts.map(text => [text, { id: text, text, letters: [...text], audio: '' }]));
/** @param {string} word @param {number} score @param {number} minutes @param {{hinted?: boolean, tripped?: string[], dataset?: string}} [more] */
const rated = (word, score, minutes, { hinted = false, tripped = [], dataset = 'd' } = {}) =>
  ({ at: at(minutes).toISOString(), score, data: { dataset, word, hinted, tripped } });

test('letter evidence follows rating and hint, and never blames untapped letters', () => {
  const letters = ['α', 'β', 'α', 'γ'];
  for (const score of [1, 2]) {
    assert.deepEqual(letterEvidence(letters, score, false, ['α']), { credited: ['β', 'γ'], missed: ['α'] });
    assert.deepEqual(letterEvidence(letters, score, false, []), { credited: ['α', 'β', 'γ'], missed: [] });
    assert.deepEqual(letterEvidence(letters, score, true, ['α']), { credited: [], missed: ['α'] });
  }
  for (const score of [-2, -1]) {
    for (const hinted of [false, true]) {
      assert.deepEqual(letterEvidence(letters, score, hinted, ['γ']), { credited: [], missed: ['γ'] });
    }
  }
});

test('a word is struggling until it is last rated above 0', () => {
  const words = deck('αβ');
  const after = (/** @type {number[]} */ ...scores) =>
    isStruggling(replay(scores.map((score, index) => rated('αβ', score, index)), words, 'd'), 'αβ');
  assert.equal(after(), true);
  assert.equal(after(-1), true);
  assert.equal(after(-2), true);
  assert.equal(after(1), false);
  assert.equal(after(2), false);
  assert.equal(after(1, -1), true);
});

test('switching between struggling and not makes a word due at once', () => {
  const words = deck('αβ');
  const due = (/** @type {number[]} */ ...scores) =>
    replay(scores.map((score, index) => rated('αβ', score, index)), words, 'd').cards.get('αβ')?.due.getTime();
  assert.equal(due(1), at(0).getTime());
  assert.ok(Number(due(-2)) > at(0).getTime());
  assert.ok(Number(due(1, 1)) > at(1).getTime());
  assert.equal(due(1, 1, -2), at(2).getTime());
});

test('replays only the reviews of this dataset and its words', () => {
  const words = deck('αβ');
  const progress = replay([
    rated('αβ', 1, 0, { dataset: 'other' }),
    rated('gone', 1, 1),
    { at: at(2).toISOString(), score: 1, data: { letters: 'αβ' } },
    { at: at(3).toISOString() },
  ], words, 'd');
  assert.equal(progress.cards.size, 0);
  assert.equal(progress.evidence.size, 0);
});

test('a letter is solid after three words, not after three readings of one', () => {
  const words = deck('αβ', 'αγ', 'αδ', 'αε');
  const solid = (/** @type {ReturnType<typeof rated>[]} */ events) => solidLetters(words, replay(events, words, 'd'));
  assert.equal(solid([0, 1, 2].map(minute => rated('αβ', 1, minute))).has('α'), false);
  const three = [rated('αβ', 1, 0), rated('αγ', 2, 1), rated('αδ', 1, 2)];
  assert.equal(solid(three).has('α'), true);
  // β occurs in one word only, so one is enough.
  assert.equal(solid(three).has('β'), true);
  // The most recent evidence is a miss, though three words last gave credit before it.
  assert.equal(solid([...three, rated('αε', 1, 3, { tripped: ['α'] })]).has('α'), false);
  // Credit from a fourth word after that miss restores it.
  assert.equal(solid([...three, rated('αε', 1, 3, { tripped: ['α'] }), rated('αβ', 1, 4)]).has('α'), true);
  // A word's latest evidence replaces its earlier credit.
  assert.equal(solid([...three, rated('αβ', -2, 3, { tripped: ['α'] }), rated('αγ', 1, 4)]).has('α'), false);
  // Readings with the picture credit nothing.
  assert.equal(solid(three.map(event => ({ ...event, data: { ...event.data, hinted: true } }))).size, 0);
});

test('an unseen word has the fewest letters that are not solid, but at least one', () => {
  const words = [...deck('αβ', 'αα', 'αγδ', 'γδε').values()];
  const ids = (/** @type {string[]} */ ...solid) => nextUnseen(words, new Set(solid)).map(word => word.id);
  assert.deepEqual(ids(), ['αα']);
  assert.deepEqual(ids('α'), ['αβ']);
  assert.deepEqual(ids('α', 'β'), ['αγδ']);
  assert.deepEqual(ids('α', 'β', 'γ', 'δ', 'ε'), ['αβ', 'αα', 'αγδ', 'γδε']);
});

test('draws due words first at 0.7, falls back, and never repeats the last word', () => {
  const words = deck('αβ', 'γ', 'δεζ');
  const progress = replay([rated('αβ', 1, 0)], words, 'd');
  const pick = (/** @type {number} */ roll, /** @type {string | undefined} */ last, from = progress) =>
    draw(words, from, last, at(1), () => roll)?.id;
  assert.equal(pick(0.69, undefined), 'αβ');
  assert.equal(pick(0.7, undefined), 'γ');
  assert.equal(pick(0, 'αβ'), 'γ');
  assert.equal(pick(0, undefined, replay([], words, 'd')), 'γ');
  const onlyDue = replay([...words.keys()].map(id => rated(id, 1, 0)), words, 'd');
  assert.ok(pick(0.9, undefined, onlyDue));
  const nothing = replay([0, 0.5].flatMap(minute => [...words.keys()].map(id => rated(id, 2, minute))), words, 'd');
  assert.equal(pick(0, undefined, nothing), undefined);
});

test('script-words-grc is consistent and covers the Greek alphabet', () => {
  const files = new URL('../src/datasets/script-words-grc/files/', import.meta.url);
  /** @type {import('../src/views/script-reading/scheduler.mjs').Word[]} */
  const words = JSON.parse(readFileSync(new URL('words.json', files), 'utf8'));
  assert.equal(new Set(words.map(word => word.id)).size, words.length);
  assert.equal(new Set(words.map(word => word.text)).size, words.length);
  const segmenter = new Intl.Segmenter('grc', { granularity: 'grapheme' });
  for (const { id, text, letters, audio, image } of words) {
    assert.match(id, /^[a-z0-9-]+$/);
    assert.match(text, /^[\p{L}\p{M}]+$/u);
    const bases = [...segmenter.segment(text)].map(({ segment }) =>
      segment.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace('ς', 'σ'));
    assert.deepEqual(letters, bases, id);
    for (const path of [audio, image]) if (path) assert.ok(existsSync(new URL(path, files)), path);
  }
  for (const letter of 'αβγδεζηθικλμνξοπρστυφχψω') {
    const count = words.filter(word => word.letters.includes(letter)).length;
    assert.ok(count >= 3, `${letter} occurs in ${count} words`);
  }
});
