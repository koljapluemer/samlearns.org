import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { geoArea, geoAzimuthalEqualArea } from 'd3';
import { seeded } from 'theadoc/daily';
import { regionScore } from 'theadoc/globe';
import { gradeOf, mapScore, remark, standings, thin } from '../src/views/region-sketch/progress.mjs';
import { chooseRound, introduce, replay } from '../src/views/region-sketch/round.mjs';

const TOPIC = 'india-regions';
const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const now = new Date('2026-07-14T12:00:00.000Z');
const old = new Date('2026-07-01T12:00:00.000Z');

/** @param {string} region @param {Date} at @param {-2 | -1 | 1 | 2} score */
function attempt(region, at, topic = TOPIC, score = /** @type {const} */ (1)) {
  return { kind: 'learningEvent', id: `${topic}/${region}/${+at}`, at: +at, about: [{ ref: 'topic:geography' }],
    source: 'theadoc/region-sketch', score, data: { topic, region } };
}

test('study and first practice are separate, and skipped regions return', () => {
  const cards = replay([attempt('a', old, 'europe-regional-languages')], TOPIC);
  assert.deepEqual(introduce(ids, cards), ['a', 'b', 'c', 'd']);
  const round = chooseRound(ids, introduce(ids, cards), cards, now, seeded('first round'));
  assert.equal(round.length, 3);
  assert.equal(new Set(round).size, 3);
  assert.ok(round.every(id => ids.slice(0, 4).includes(id)));
  const skipped = ids.slice(0, 4).find(id => !round.includes(id));
  const next = introduce(ids, replay(round.map(id => attempt(id, now)), TOPIC));
  assert.equal(next[0], skipped);
  assert.ok(round.every(id => !next.includes(id)));
});

test('mixed rounds can use all due regions, with up to three studied regions and no early reviews', () => {
  const cards = replay([
    ...['a', 'b', 'c', 'd'].map(id => attempt(id, old)),
    attempt('e', now),
    attempt('f', old, 'europe-regional-languages'),
  ], TOPIC);
  const studied = introduce(ids, cards);
  assert.deepEqual(studied, ['f', 'g', 'h']);
  const seen = new Set();
  const lengths = new Set();
  const orders = new Set();
  for (let seed = 0; seed < 80; seed++) {
    const round = chooseRound(ids, studied, cards, now, seeded(String(seed)));
    assert.equal(new Set(round).size, round.length);
    assert.ok(!round.includes('e'));
    assert.ok(round.filter(id => studied.includes(id)).length <= 3);
    round.forEach(id => seen.add(id));
    lengths.add(round.length);
    orders.add(round.join(''));
  }
  assert.deepEqual([...seen].sort(), ['a', 'b', 'c', 'd', 'f', 'g', 'h']);
  assert.deepEqual([...lengths].sort(), [3, 4, 5]);
  assert.ok(orders.size > 5);
});

test('review-only and end-of-topic rounds can have zero, one or two exercises', () => {
  const cards = replay([attempt('a', old), attempt('b', now), attempt('c', old)], TOPIC);
  assert.deepEqual(chooseRound(['b'], [], cards, now), []);
  assert.deepEqual(chooseRound(['a', 'b'], [], cards, now), ['a']);
  assert.deepEqual(chooseRound(['a', 'b', 'c'], [], cards, now).sort(), ['a', 'c']);
  assert.deepEqual(chooseRound(['b', 'd'], ['d'], cards, now), ['d']);
});

const unproject = geoAzimuthalEqualArea().scale(1).translate([0, 0]).invert;
const box = (x, y, w, h) => [[x-w, y-h], [x+w, y-h], [x+w, y+h], [x-w, y+h]].map(unproject);
const square = box(0, 0, 0.06, 0.06);

test('region scoring distinguishes placement, size, and shape', () => {
  assert.deepEqual(regionScore(square, [square]), { score: 1, iou: 1, coverage: 1, size: 1, shape: 1 });
  assert.equal(regionScore([...square].reverse(), [square]).score, 1);
  const elsewhere = regionScore(box(0.35, 0, 0.06, 0.06), [square]);
  assert.equal(elsewhere.score, 0);
  assert.ok(elsewhere.size > 0.97 && elsewhere.shape > 0.97);
  const scaled = regionScore(box(0, 0, 0.03, 0.03), [square]);
  assert.ok(Math.abs(scaled.size - 0.25) < 0.01 && scaled.shape > 0.97);
  const distorted = regionScore(box(0, 0, 0.12, 0.03), [square]);
  assert.ok(distorted.size > 0.97 && distorted.shape < 0.4);
  assert.ok(regionScore(box(0.018, 0, 0.06, 0.06), [square]).score > distorted.score);
});

test('region scoring counts holes as outside and gives degenerate sketches zero credit', () => {
  const hole = box(0, 0, 0.03, 0.03);
  const result = regionScore(square, [square, hole]);
  assert.equal(result.coverage, 1);
  assert.ok(Math.abs(result.iou - 0.75) < 0.02);
  assert.ok(result.shape < 0.9 && result.size < 0.9);
  for (const stroke of [[], [[0, 0], [1, 0], [2, 0]], [[0, 0], [0, 0], [0, 0]]]) {
    assert.deepEqual(regionScore(stroke, [square]), { score: 0, iou: 0, coverage: 0, size: 0, shape: 0 });
  }
});

test('demo outlines are closed, render the right side, and include sources', async () => {
  for (const [topic, count] of [[TOPIC, 8], ['europe-regional-languages', 6], ['eu-countries', 27]]) {
    const file = new URL(`../src/datasets/${topic}/files/regions.json`, import.meta.url);
    const { regions } = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(regions.length, count);
    assert.equal(new Set(regions.map(region => region.id)).size, count);
    for (const { id, ring, name, note, source } of regions) {
      assert.ok(name && note && new URL(source).protocol === 'https:', id);
      assert.deepEqual(ring[0], ring.at(-1), id);
      const area = geoArea({ type: 'Polygon', coordinates: [ring] });
      assert.ok(area > 0 && area < 0.02, id);
    }
  }
});

test('a match gets one of four grades', () => {
  assert.deepEqual([1, 0.75, 0.74, 0.5, 0.49, 0.3, 0.29, 0].map(match => gradeOf(match).score), [2, 2, 1, 1, -2, -2, -2, -2]);
  assert.deepEqual([0.8, 0.6, 0.4, 0.1].map(match => gradeOf(match).label), ['Excellent', 'Good', 'Close', 'Not yet']);
});

test('standings tell level, due state and matches, also for sketches recorded without a match', () => {
  const day = 86_400_000;
  const sketched = (region, at, score, match) => ({ ...attempt(region, at, TOPIC, score), data: { topic: TOPIC, region, match, sketch: [[1, 2]] } });
  const entries = [
    attempt('a', old),
    ...[60, 50, 30].map(days => sketched('b', new Date(+now - days * day), 2, 0.8)),
    sketched('c', new Date(+now - 60_000), 1, 0.7), sketched('c', new Date(+now - 1000), -2, 0.1),
    attempt('d', old, 'europe-regional-languages'),
  ];
  const all = standings(['a', 'b', 'c', 'd'], entries, TOPIC, now);
  assert.deepEqual(all.map(({ level }) => level), ['learning', 'known', 'weak', 'new']);
  assert.equal(all[0].due, true);
  assert.equal(all[3].due, false);
  assert.deepEqual([all[2].latest, all[2].best, all[2].attempts.length], [0.1, 0.7, 2]);
  assert.equal(all[0].latest, undefined);
  assert.ok(Math.abs(mapScore(all) - (0.5 + 0.8 + 0.1) / 4) < 1e-9);
  assert.equal(mapScore([]), 0);
});

test('remarks name size and direction whichever way the sketch was drawn', () => {
  assert.equal(remark(square, square, 1), 'Size and place are right. The shape is close.');
  for (const stroke of [box(0.05, 0, 0.03, 0.03), box(0.05, 0, 0.03, 0.03).reverse()]) {
    assert.match(remark(stroke, square, 0.8), /^75% too small, about 300 km too far east\. The shape is roughly right\.$/);
  }
  assert.match(remark(box(0, -0.05, 0.06, 0.06), square, 0.5), /too far north\. The shape is off\.$/);
  assert.equal(remark([], square, 0), 'The sketch encloses no area.');
});

test('a kept sketch is small and still scores like the one drawn', async () => {
  const file = new URL('../src/datasets/eu-countries/files/regions.json', import.meta.url);
  for (const { id, ring } of JSON.parse(await readFile(file, 'utf8')).regions) {
    const kept = thin(ring);
    assert.ok(kept.length <= 48 && JSON.stringify(kept).length < 1000, id);
    assert.ok(regionScore(kept, [ring]).score > 0.85, id);
  }
});
