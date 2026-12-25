import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  GAP, IN_PLAY, PER_DAY, SCENE_EVERY, ease, familiar, isScene, levelFor, meet, nearest, pick, replay, reviewsFrom, sentence,
} from '../src/views/listening-clips/scheduler.mjs';

/**
 * @typedef {import('../src/views/listening-clips/scheduler.mjs').Clip} Clip
 * @typedef {import('../src/views/listening-clips/scheduler.mjs').Review} Review
 * @typedef {import('../src/views/listening-clips/scheduler.mjs').Grade} Grade
 */

const files = new URL('../src/datasets/listening-clips-ita/files/', import.meta.url);
const read = (/** @type {string} */ name) => JSON.parse(readFileSync(new URL(name, files), 'utf8'));
const ranks = read('ranks.json');
const NOW = Date.UTC(2026, 11, 25, 9);
const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** @param {string} id @param {string} lemma @param {boolean} scene @returns {Clip} */
function clip(id, lemma, scene) {
  /** @param {import('../src/views/listening-clips/scheduler.mjs').Level} level @param {number} end @param {string} words */
  const passage = (level, end, words) => ({ level, start: 0, end, text: `${id} ${words}`, words: words.split(' ') });
  const passages = [passage('none', 2, lemma)];
  if (!scene) passages.push(passage('little', 6, `${lemma} e il casa`));
  return { id, lemma, channel: id, passages, ...(scene ? { visual: 'direct' } : { clarity: 1 }) };
}

/** 8 expressions with 12 clips each, and 40 scenes of 20 actions. */
const pool = () => [
  ...Array.from({ length: 96 }, (_, i) => clip(`e${i}`, `detto${i % 8}`, false)),
  ...Array.from({ length: 40 }, (_, i) => clip(`s${i}`, `fare${i % 20}`, true)),
];

/** Watches `count` clips from `start`, 12 s apart, and gives their indexes. */
function watch(/** @type {Clip[]} */ clips, /** @type {Review[]} */ reviews, /** @type {number} */ start, /** @type {number} */ count, /** @type {Grade} */ grade) {
  return Array.from({ length: count }, (_, step) => {
    const at = start + step * 12_000;
    const choice = pick(clips, reviews, { ranks, now: at });
    assert.ok(choice);
    const { id, lemma, passages } = clips[choice.clip];
    reviews.push({ clip: id, target: lemma, at, grade, level: passages[choice.passage].level });
    return choice.clip;
  });
}

// The first tests are those of the prototype's scheduler.rs.
test('no clip or sentence plays twice a day, then the one heard longest ago', () => {
  const clips = pool();
  clips[8].passages[0].text = clips[0].passages[0].text.toUpperCase() + '!';
  /** @type {Review[]} */
  const reviews = [];
  const heard = watch(clips, reviews, NOW, clips.length - 1, 'partly');
  assert.equal(new Set(heard.map(i => sentence(clips[i]))).size, clips.length - 1);
  assert.equal(watch(clips, reviews, NOW + HOUR, 1, 'partly')[0], heard[0]);
});

test('expressions recur in other clips, then rest', () => {
  const clips = pool();
  /** @type {Review[]} */
  const reviews = [];
  const heard = watch(clips, reviews, NOW, 32, 'partly');
  /** @type {Map<string, number[]>} */
  const places = new Map();
  heard.forEach((i, step) => {
    if (!isScene(clips[i])) places.set(clips[i].lemma, [...places.get(clips[i].lemma) ?? [], step]);
  });
  assert.ok(places.size <= IN_PLAY + 1);
  assert.ok([...places.values()].some(steps => steps.length >= 4));
  for (const steps of places.values()) {
    assert.ok(steps.length <= PER_DAY);
    assert.ok(steps.every((step, i) => !i || step - steps[i - 1] > GAP));
  }
  const following = watch(clips, reviews, NOW + DAY, 5, 'partly');
  assert.ok(following.every(i => !heard.includes(i)));
  assert.ok(following.filter(i => places.has(clips[i].lemma)).length >= 3);
});

test('scenes come between, and more often after misses', () => {
  const clips = pool();
  const count = (/** @type {Grade} */ grade) => watch(clips, [], NOW, 24, grade).filter(i => isScene(clips[i])).length;
  assert.equal(count('partly'), 24 / SCENE_EVERY);
  assert.ok([11, 12].includes(count('missed')));
});

test('waits grow with success, and the surroundings go', () => {
  /** @type {ReturnType<typeof meet> | undefined} */
  let target;
  let now = NOW;
  const intervals = [];
  for (let index = 0; index < 4; index++) {
    target = meet(target, index, now, 'understood');
    intervals.push(target.interval);
    now += target.interval * DAY;
  }
  assert.deepEqual(intervals, [1, 2.5, 6.25, 15.625]);
  assert.equal(levelFor(target), 'none');
  const missed = meet(target, 4, now, 'missed');
  assert.equal(missed.interval, 3);
  assert.equal(levelFor(missed), 'little');
  // Meeting it again the same day says nothing about the next wait.
  assert.equal(meet(missed, 5, now + 60_000, 'understood').interval, 3);
});

test('struggling does not bring the same few every day', () => {
  const clips = pool();
  /** @type {Review[]} */
  const reviews = [];
  const met = new Set();
  for (let day = 0; day < 6; day++) {
    for (const i of watch(clips, reviews, NOW + day * DAY, 30, 'missed')) if (!isScene(clips[i])) met.add(clips[i].lemma);
  }
  assert.equal(met.size, 8);
});

test('clear scenes introduce an expression', () => {
  const clips = pool();
  clips[43].clarity = 2;
  const heard = watch(clips, [], NOW, 2, 'partly');
  assert.ok(isScene(clips[heard[0]]));
  assert.equal(heard[1], 43);
});

test('drawn clips lead up to the natural ones', () => {
  const clips = pool();
  for (const step of [1, 2, 3]) clips.push({ ...clip(`d${step}`, 'detto0', false), step });
  const played = (/** @type {Grade} */ grade, /** @type {number} */ days) => {
    /** @type {Review[]} */
    const reviews = [];
    for (let day = 0; day < days; day++) watch(clips, reviews, NOW + day * DAY, 30, grade);
    return reviews.filter(review => review.target === 'detto0').map(review => review.clip);
  };
  const heard = played('partly', 1);
  assert.deepEqual(heard.slice(0, 3), ['d1', 'd2', 'd3']);
  assert.match(heard[3], /^e/u);
  // A missed step comes back on another day, and after three misses the next one follows.
  assert.deepEqual(played('missed', 4).slice(0, 4), ['d1', 'd1', 'd1', 'd2']);
});

test('trashed clips never return, and hold no step up', () => {
  const clips = pool();
  clips[0].step = 1;
  clips[8].step = 2;
  /** @type {Review[]} */
  const reviews = [{ clip: 'e0', target: 'detto0', at: NOW, grade: 'trashed' }];
  assert.ok(!replay(clips, reviews, NOW).targets.has('detto0'));
  const heard = [];
  for (let day = 0; day < 6; day++) heard.push(...watch(clips, reviews, NOW + day * DAY, 30, 'partly'));
  assert.ok(!heard.includes(0));
  assert.ok(heard.includes(8));
  const only = [clip('a', 'eccofatto', false)];
  assert.equal(pick(only, [{ clip: 'a', at: NOW, grade: 'trashed' }], { ranks, now: NOW + DAY }), undefined);
});

test('there is always a next clip while one may play', () => {
  assert.equal(pick([], [], { ranks, now: NOW }), undefined);
  const clips = [clip('a', 'eccofatto', false)];
  assert.ok(pick(clips, [{ clip: 'a', at: NOW, grade: 'skipped' }], { ranks, now: NOW }));
  assert.equal(pick(clips, [], { ranks, now: NOW }, { skip: () => true }), undefined);
});

test('a clip that cannot play does not hold up the next step', () => {
  const clips = [{ ...clip('d1', 'detto', false), step: 1 }, { ...clip('d2', 'detto', false), step: 2 }];
  assert.equal(pick(clips, [], { ranks, now: NOW }, { skip: item => item.id === 'd1' })?.clip, 1);
});

test('familiar words, slow speech and hints from other views make a passage easier', () => {
  const doubt = new Map();
  const knowledge = { ranks, now: NOW };
  assert.ok(familiar('il', doubt, knowledge) > 0.9);
  assert.ok(familiar('scarpetta', doubt, knowledge) < 0.1);
  assert.ok(familiar('scarpetta', doubt, { ...knowledge, hints: new Map([['scarpetta', 1]]) }) > 0.5);
  const item = clip('a', 'detto', false);
  const passage = { ...item.passages[1], words: ['il', 'casa'] };
  assert.ok(ease(item, passage, doubt, knowledge) > ease(item, { ...passage, words: ['scarpetta'] }, doubt, knowledge));
  assert.ok(ease(item, passage, doubt, knowledge) > ease(item, { ...passage, end: 0.5 }, doubt, knowledge));
  assert.equal(nearest(item, 'more'), 1);
});

test('reviews come from the events, earlier ones included, and removed clips can come back', () => {
  const data = { language: 'ita', target: 'piegare' };
  const events = [
    { at: NOW, data: { ...data, kind: 'gist', clip: 'a', grade: 2, plays: 1, revealed: false } },
    { at: NOW + 1, data: { ...data, kind: 'check', clip: 'a', heard: false } },
    { at: NOW + 2, data: { ...data, kind: 'gist', language: 'vie', clip: 'b', grade: 0 } },
    { at: NOW + 3, data: { ...data, kind: 'gist', clip: 'c', grade: 5 } },
    { at: NOW + 4, data: { ...data, kind: 'skip', clip: 'd', level: 'little' } },
    { at: NOW + 5, data: { ...data, kind: 'trash', clip: 'e' } },
    { at: NOW + 6 },
  ];
  const reviews = [
    { clip: 'a', at: NOW, grade: 'understood', target: 'piegare' },
    { clip: 'd', at: NOW + 4, grade: 'skipped', target: 'piegare', level: 'little' },
  ];
  assert.deepEqual(reviewsFrom(events, 'ita'), [...reviews, { clip: 'e', at: NOW + 5, grade: 'trashed', target: 'piegare' }]);
  assert.deepEqual(reviewsFrom([...events, { at: NOW + 7, data: { kind: 'restore', language: 'ita' } }], 'ita'), reviews);
});

test('every clip of the dataset can play, and has a still', () => {
  /** @type {(Clip & { video?: string, file?: string, title?: string, ratio: number })[]} */
  const clips = read('clips.json');
  const stills = read('stills.json');
  assert.equal(new Set(clips.map(item => item.id)).size, clips.length);
  for (const item of clips) {
    assert.ok(item.lemma && item.ratio > 0.3 && item.ratio < 3 && stills[item.id], item.id);
    assert.ok(item.passages.length, item.id);
    for (const { start, end, text } of item.passages) assert.ok(start >= 0 && end > start && text, item.id);
    if (item.file) {
      assert.ok(existsSync(new URL(item.file, files)), item.id);
      assert.ok(item.step, item.id);
    } else {
      assert.match(item.video ?? '', /^[\w-]{11}$/u, item.id);
      assert.ok(item.title && item.channel, item.id);
    }
  }
});

test('two weeks with the real clips bring no repeat within a day', () => {
  /** @type {Clip[]} */
  const clips = read('clips.json');
  /** @type {Review[]} */
  const reviews = [];
  for (let day = 0; day < 14; day++) {
    const heard = watch(clips, reviews, NOW + day * DAY, 20, day % 3 ? 'partly' : 'missed');
    assert.equal(new Set(heard.map(i => sentence(clips[i]))).size, heard.length);
  }
});
