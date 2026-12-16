import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { retrievability, review } from 'theadoc/srs';
import {
  CHECK_EVERY, DUE, RECENT, known, pick, predict, replay, reviewsFrom, shouldCheck,
} from '../src/views/listening-clips/scheduler.mjs';

const DAY = 86400;
const ranks = JSON.parse(readFileSync(new URL('../src/datasets/listening-clips-ita/files/ranks.json', import.meta.url), 'utf8'));
const now = Date.UTC(2026, 11, 15);

/** @param {string} id @param {string} group @param {string} visual */
const clip = (id, group, visual) => ({
  id, video: id, start: 0, end: 68 / 15, text: 'Pieghiamo il foglio a metà.', lemma: 'piegare', form: 'pieghiamo',
  words: ['piegare', 'il', 'foglio', 'a', 'metà'], group, channel: id, visual,
});

// From the prototype's scheduler.rs.
test('a small pool starts with the supported anchor, then moves to a different clip', () => {
  const clips = [clip('anchor', 'fold', 'direct'), clip('variant', 'fold', 'partial')];
  assert.equal(pick(clips, [], { ranks, now }), 0);
  const reviews = [{ clip: 'anchor', target: 'piegare', at: now, grade: /** @type {const} */ (2), plays: 1, revealed: false, heard: true }];
  assert.equal(pick(clips, reviews, { ranks, now }), 1);
});

/** @param {number} at ms @param {boolean} heard */
const check = (at, heard) => ({ clip: 'a', target: 'piegare', at, grade: /** @type {const} */ (2), plays: 2, revealed: false, heard });

test('target checks review the word as Good when heard and Again when not', () => {
  const clips = [clip('a', 'fold', 'direct')];
  const { memory } = replay(clips, [check(now, true), check(now + 10 * DAY * 1000, false)], { ranks });
  /** @type {Map<string, import('theadoc/srs').Card>} */
  const expected = new Map();
  review(expected, 'piegare', new Date(now), 1);
  review(expected, 'piegare', new Date(now + 10 * DAY * 1000), -2);
  assert.deepEqual(memory.get('piegare'), expected.get('piegare'));
});

test('a forgotten word loses stability, a heard one gains it after a day', () => {
  const clips = [clip('a', 'fold', 'direct')];
  const stability = (/** @type {ReturnType<typeof check>[]} */ reviews) =>
    /** @type {import('theadoc/srs').Card} */ (replay(clips, reviews, { ranks }).memory.get('piegare')).stability;
  const first = stability([check(now, true)]);
  const later = now + 10 * DAY * 1000;
  assert.ok(stability([check(now, true), check(later, true)]) > first);
  assert.ok(stability([check(now, true), check(later, false)]) < first);
});

test('replay time never runs backwards, and a word heard lately is not due', () => {
  const clips = [clip('a', 'fold', 'direct')];
  const { memory, time } = replay(clips, [check(now, true), check(now - DAY * 1000, true)], { ranks });
  assert.equal(time, now / 1000);
  const card = /** @type {import('theadoc/srs').Card} */ (memory.get('piegare'));
  assert.equal(card.reps, 2);
  assert.ok(retrievability(card, new Date(now)) >= DUE);
  assert.ok(retrievability(card, new Date(now + 100 * DAY * 1000)) < DUE);
});

test('the frequency prior gives common words good odds and moves towards other views', () => {
  const memory = new Map();
  assert.ok(known('il', memory, 0, { ranks }) > 0.9);
  assert.ok(known('scarpetta', memory, 0, { ranks }) < 0.1);
  const hinted = known('scarpetta', memory, 0, { ranks, hints: new Map([['scarpetta', 1]]) });
  assert.ok(hinted > 0.5);
});

test('the picture lifts the prediction, and fast speech lowers it', () => {
  const p = () => 0.6;
  const [, audio, video] = predict(clip('a', 'fold', 'direct'), p, 0);
  assert.ok(video > audio);
  const fast = { ...clip('b', 'fold', 'direct'), end: 1 };
  assert.ok(predict(fast, p, 0)[1] < audio);
});

test('first-play ratings calibrate listening; replays and reveals do not', () => {
  const clips = [clip('a', 'fold', 'direct')];
  const review = { clip: 'a', at: now, grade: /** @type {const} */ (0), plays: 1, revealed: false };
  assert.ok(replay(clips, [review], { ranks }).listening < 0);
  assert.equal(replay(clips, [{ ...review, plays: 2 }], { ranks }).listening, 0);
  assert.equal(replay(clips, [{ ...review, revealed: true }], { ranks }).listening, 0);
});

test('clips that cannot play are skipped, and nothing is left when none can', () => {
  const clips = [clip('anchor', 'fold', 'direct'), clip('variant', 'fold', 'partial')];
  assert.equal(pick(clips, [], { ranks, now }, { skip: new Set(['anchor']) }), 1);
  assert.equal(pick(clips, [], { ranks, now }, { skip: new Set(['anchor', 'variant']) }), undefined);
});

test('a clip does not return within RECENT ratings while another can play', () => {
  const clips = [clip('anchor', 'fold', 'direct'), clip('b', 'fold', 'partial'), clip('c', 'cut', 'partial')];
  /** @param {string} id @param {number} i */
  const seen = (id, i) => ({ clip: id, at: now + i, grade: /** @type {const} */ (2), plays: 1, revealed: false });
  assert.notEqual(pick(clips, [seen('anchor', 0), seen('b', 1)], { ranks, now }), 0);
  // With every clip seen lately, the one seen longest ago may return, but not the last.
  const all = [seen('anchor', 0), seen('b', 1), seen('c', 2)];
  assert.notEqual(pick(clips, all, { ranks, now }), 2);
});

test('the only clip comes back when there is no other', () => {
  const clips = [clip('a', 'fold', 'direct')];
  assert.equal(pick(clips, [{ clip: 'a', at: now, grade: 2, plays: 1, revealed: false }], { ranks, now }), 0);
});

test('a target check follows every third clean first play', () => {
  assert.equal(shouldCheck(CHECK_EVERY, { plays: 1, revealed: false }), true);
  assert.equal(shouldCheck(CHECK_EVERY - 1, { plays: 1, revealed: false }), false);
  assert.equal(shouldCheck(CHECK_EVERY, { plays: 2, revealed: false }), false);
  assert.equal(shouldCheck(CHECK_EVERY, { plays: 1, revealed: true }), false);
});

test('reviews come from gist events, completed by the check that follows', () => {
  const events = [
    { at: now, data: { kind: 'gist', language: 'ita', clip: 'a', grade: 2, plays: 1, revealed: false, target: 'piegare' } },
    { at: now + 1000, data: { kind: 'check', language: 'ita', clip: 'a', heard: false } },
    { at: now + 2000, data: { kind: 'gist', language: 'vie', clip: 'b', grade: 0, plays: 1, revealed: false } },
    { at: now + 3000, data: { kind: 'gist', language: 'ita', clip: 'c', grade: 5, plays: 1, revealed: false } },
    { at: now + 4000 },
  ];
  assert.deepEqual(reviewsFrom(events, 'ita'), [
    { clip: 'a', at: now, grade: 2, plays: 1, revealed: false, target: 'piegare', heard: false },
  ]);
});

test('every clip of the dataset has a cut, words and its target among them', () => {
  const clips = JSON.parse(readFileSync(new URL('../src/datasets/listening-clips-ita/files/clips.json', import.meta.url), 'utf8'));
  assert.equal(new Set(clips.map((/** @type {{ id: string }} */ item) => item.id)).size, clips.length);
  for (const item of clips) {
    assert.ok(item.end > item.start && item.match >= item.start - 1 && item.match <= item.end, item.id);
    assert.ok(item.words.length && item.words.includes(item.lemma), item.id);
    assert.match(item.video, /^[\w-]{11}$/u, item.id);
  }
});
