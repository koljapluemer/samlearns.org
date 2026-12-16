import assert from 'node:assert/strict';
import { test } from 'node:test';
import { geoOrthographic } from 'd3';
import { createBaseMap } from 'theadoc/globe';

const square = [[[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]]];
const layer = { land: square, lakes: [], rivers: [] };

/** A pack whose files resolve or fail when the test says so. */
function fakePack() {
  /** @type {string[]} */
  const asked = [];
  /** @type {Map<string, { resolve: (data: any) => void, reject: (error: Error) => void }>} */
  const pending = new Map();
  const pack = /** @type {import('theadoc').Pack} */ (/** @type {unknown} */ ({
    has: () => true,
    json: (/** @type {string} */ path) => {
      asked.push(path);
      return new Promise((resolve, reject) => pending.set(path, { resolve, reject }));
    },
  }));
  return { pack, asked, pending };
}

/** Draws once and says how many land fills it made. @param {ReturnType<typeof createBaseMap>} map */
function landFills(map) {
  let fills = 0;
  const ctx = /** @type {any} */ ({
    canvas: { width: 0, height: 0 }, fillStyle: '',
    clearRect() {}, setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, arc() {},
    fill() { if (this.fillStyle === 'land') fills++; },
  });
  const projection = geoOrthographic().rotate([-5, -5]);
  map.draw(ctx, projection, { width: 300, height: 300, moving: false, palette: { ocean: 'ocean', land: 'land', coast: 'coast', river: 'river' } });
  return fills;
}

test('the base map loads its coarse layer first and finer ones only after it', async t => {
  Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
  t.after(() => { delete /** @type {any} */ (globalThis).devicePixelRatio; });
  const map = createBaseMap(() => {});
  const { pack, asked, pending } = fakePack();
  const ready = map.use(pack);
  assert.deepEqual(asked, ['110m.json']);
  assert.equal(landFills(map), 0);
  assert.deepEqual(asked, ['110m.json'], 'nothing finer before the coarse layer');
  pending.get('110m.json')?.resolve(layer);
  await ready;
  assert.equal(landFills(map), 1);
  assert.ok(asked.includes('50m.json'));
  assert.equal(map.use(pack), ready, 'the same pack again changes nothing');
});

test('without its coarse layer the globe stays plain', async t => {
  Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
  t.after(() => { delete /** @type {any} */ (globalThis).devicePixelRatio; });
  const warn = console.warn;
  console.warn = () => {};
  t.after(() => { console.warn = warn; });
  const map = createBaseMap(() => {});
  const { pack, asked, pending } = fakePack();
  const ready = map.use(pack);
  pending.get('110m.json')?.reject(new Error('missing'));
  await ready;
  assert.equal(landFills(map), 0);
  assert.deepEqual(asked, ['110m.json']);
  await map.use(undefined);
  assert.equal(landFills(map), 0);
});

test('a late layer from an earlier pack is ignored', async t => {
  Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
  t.after(() => { delete /** @type {any} */ (globalThis).devicePixelRatio; });
  let redraws = 0;
  const map = createBaseMap(() => { redraws++; });
  const first = fakePack();
  const second = fakePack();
  const old = map.use(first.pack);
  const ready = map.use(second.pack);
  const before = redraws;
  first.pending.get('110m.json')?.resolve(layer);
  await old;
  assert.equal(redraws, before);
  assert.equal(landFills(map), 0);
  second.pending.get('110m.json')?.resolve(layer);
  await ready;
  assert.equal(landFills(map), 1);
});
