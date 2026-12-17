import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { geoAzimuthalEqualArea, geoConicConformal } from 'd3';
import { pointInRing } from 'theadoc/globe';
import { centroid, cutRing, signedArea } from '../src/views/country-sketch/curve.mjs';
import { matchSketch, pairOutlines, rate, remarks } from '../src/views/country-sketch/compare.mjs';
import {
  addStroke, canRemove, claimGap, closeDraft, deleteShape, drafts, emptySketch, findGap, insertNode, isJunction, outline, removeNode, segments, takeOtherSide,
} from '../src/views/country-sketch/model.mjs';

/** @typedef {[number, number]} Point */
const options = { reach: 14, detail: 2.5 };
/** A stroke through corners, sampled like a pointer's. @param {Point[]} corners */
const stroke = corners => corners.flatMap(([x, y], i) => i === corners.length - 1 ? [[x, y]] : Array.from({ length: 10 }, (_, s) =>
  /** @type {Point} */ ([x + (corners[i + 1][0] - x) * s / 10, y + (corners[i + 1][1] - y) * s / 10])));
const draw = (sketch, country, ...corners) => addStroke(sketch, country, stroke(corners), options);
const areaOf = (sketch, shape) => signedArea(outline(segments(sketch), shape.ring));
const near = (actual, expected, share = 0.06) => assert.ok(Math.abs(actual - expected) <= expected * share, `${actual} is not about ${expected}`);
/** Germany as a 200 × 200 square from (0, 0). */
function withGermany() {
  const sketch = emptySketch();
  const germany = draw(sketch, 'DEU', [0, 0], [200, 0], [200, 200], [0, 200], [0, 4]).shape;
  return { sketch, germany };
}
/** Czechia below Germany's right half, from x = 100 to x = 300. */
const addCzechia = sketch => draw(sketch, 'CZE', [100, 203], [100, 300], [300, 300], [300, 100], [204, 100]).shape;

test('a stroke that returns to its start becomes a shape with few points', () => {
  const { sketch, germany } = withGermany();
  assert.ok(germany);
  assert.equal(sketch.curves[0].closed, true);
  assert.ok(germany.ring.length <= 20, `${germany.ring.length} points`);
  near(areaOf(sketch, germany), 40000, 0.03);
});

test('a stroke hooked at both ends follows the border it is attached to', () => {
  const { sketch, germany } = withGermany();
  const { shape, choice } = draw(sketch, 'POL', [195, 40], [320, 40], [320, 160], [205, 160]);
  assert.ok(shape);
  assert.deepEqual(choice, { shape: shape.id, ring: undefined, cut: undefined });
  near(areaOf(sketch, shape), 120 * 120, 0.15);
  const shared = shape.ring.filter(node => germany.ring.includes(node));
  assert.ok(shared.length >= 2);
  assert.equal(sketch.curves.length, 2);
});

test('overshooting a border cuts the overshoot off', () => {
  const { sketch } = withGermany();
  const { curve, shape } = draw(sketch, 'POL', [175, 40], [320, 40], [320, 160], [175, 160]);
  assert.ok(shape);
  assert.ok(curve.nodes.every(node => sketch.nodes[node][0] > 190));
});

test('a shape can run along two neighbours', () => {
  const { sketch, germany } = withGermany();
  const czechia = addCzechia(sketch);
  assert.ok(czechia);
  near(areaOf(sketch, czechia), 30000, 0.15);
  const { shape } = draw(sketch, 'POL', [200, 20], [420, 20], [420, 250], [300, 250]);
  assert.ok(shape);
  assert.ok(shape.ring.some(node => germany.ring.includes(node) && !czechia.ring.includes(node)));
  assert.ok(shape.ring.some(node => czechia.ring.includes(node) && !germany.ring.includes(node)));
  near(areaOf(sketch, shape), 220 * 230 - 100 * 150, 0.15);
});

test('a free area in the middle can be claimed, and a stroke through it can take either side', () => {
  const sketch = emptySketch();
  draw(sketch, 'DEU', [0, 0], [400, 0], [400, 50], [0, 50], [0, 4]);
  draw(sketch, 'FRA', [0, 50], [0, 300], [400, 300], [400, 250], [50, 250], [50, 50]);
  // Austria is a block from x = 350 to 400, so x = 50 to 350 stays free.
  draw(sketch, 'AUT', [400, 50], [400, 250]);
  const all = /** @type {import('../src/views/country-sketch/model.mjs').Shape} */ (sketch.shapes.pop());
  assert.equal(all.country, 'AUT');
  near(areaOf(sketch, all), 350 * 200, 0.1);
  assert.ok(findGap(sketch, [200, 150]));
  assert.equal(findGap(sketch, [20, 150]), undefined, 'France is taken');
  assert.equal(findGap(sketch, [900, 900]), undefined, 'the outside is no gap');

  const split = structuredClone(sketch);
  const { shape, choice } = draw(split, 'CHE', [150, 50], [150, 250]);
  assert.ok(shape && choice);
  near(areaOf(split, shape), 100 * 200, 0.1);
  const back = takeOtherSide(split, choice);
  near(areaOf(split, shape), 250 * 200, 0.1);
  takeOtherSide(split, back);
  near(areaOf(split, shape), 100 * 200, 0.1);

  const claimed = claimGap(sketch, 'CHE', [200, 150]);
  assert.ok(claimed);
  near(areaOf(sketch, claimed), 350 * 200, 0.1);
  assert.equal(findGap(sketch, [200, 150]), undefined);
});

test('a stroke through a filled country cuts the new one out of it', () => {
  const { sketch, germany } = withGermany();
  const { shape, choice } = draw(sketch, 'CZE', [60, 0], [60, 200]);
  near(areaOf(sketch, shape), 60 * 200, 0.1);
  near(areaOf(sketch, germany), 140 * 200, 0.1);
  takeOtherSide(sketch, choice);
  near(areaOf(sketch, shape), 140 * 200, 0.1);
  near(areaOf(sketch, germany), 60 * 200, 0.1);
});

test('a border that encloses the wrong area can stay open and be continued', () => {
  const { sketch } = withGermany();
  // The right border of a country below Germany encloses a bay that belongs to somebody else.
  const czechia = addCzechia(sketch);
  const bay = draw(sketch, 'SVK', [200, 20], [400, 20], [400, 250], [300, 250]);
  assert.ok(bay.shape && czechia);
  assert.equal(takeOtherSide(sketch, bay.choice), undefined);
  assert.equal(sketch.shapes.length, 2);
  assert.equal(drafts(sketch, 'SVK').length, 1);
  const { shape } = draw(sketch, 'SVK', [200, 4], [600, 4], [600, 290], [300, 290]);
  assert.ok(shape);
  near(areaOf(sketch, shape), 400 * 286 - 200 * 230, 0.1);
});

test('an open border of the same country decides which side a stroke encloses', () => {
  const sketch = emptySketch();
  draw(sketch, 'DEU', [0, 0], [400, 0], [400, 50], [0, 50], [0, 4]);
  draw(sketch, 'FRA', [0, 50], [0, 300], [400, 300], [400, 250], [50, 250], [50, 50]);
  // Belgium's outer border, left open, then its inner one, with Luxembourg as the smaller area beyond.
  const outer = draw(sketch, 'BEL', [390, 50], [390, 250]);
  takeOtherSide(sketch, outer.choice);
  const { shape } = draw(sketch, 'BEL', [120, 50], [120, 250]);
  assert.ok(shape);
  near(areaOf(sketch, shape), 270 * 200, 0.1);
});

test('an outline drawn right beside a neighbour stays by itself', () => {
  const { sketch } = withGermany();
  const { curve, shape } = draw(sketch, 'POL', [208, 20], [300, 20], [300, 180], [208, 180], [208, 24]);
  assert.ok(shape && curve.closed);
  assert.ok(curve.nodes.every(node => !isJunction(sketch, node)));
});

test('an open stroke stays a draft until it is continued or closed', () => {
  const sketch = emptySketch();
  assert.equal(draw(sketch, 'ESP', [0, 0], [100, 0], [100, 100]).shape, undefined);
  assert.equal(drafts(sketch, 'ESP').length, 1);
  const { shape } = draw(sketch, 'ESP', [103, 102], [0, 100], [2, 4]);
  assert.ok(shape);
  assert.equal(sketch.curves.length, 1);
  assert.equal(sketch.curves[0].closed, true);
  near(areaOf(sketch, shape), 10000, 0.2);

  const another = emptySketch();
  const { curve } = draw(another, 'ESP', [0, 0], [100, 0], [100, 100]);
  assert.ok(closeDraft(another, curve));
  assert.equal(drafts(another).length, 0);
});

test('parts of one country do not attach to each other', () => {
  const sketch = emptySketch();
  draw(sketch, 'ITA', [0, 0], [100, 0], [100, 100], [0, 100], [0, 4]);
  const { curve } = draw(sketch, 'ITA', [105, 20], [180, 20], [180, 80], [105, 80], [105, 24]);
  assert.ok(curve.closed);
  assert.ok(curve.nodes.every(node => !isJunction(sketch, node)));
});

test('points on a shared border belong to both countries', () => {
  const { sketch, germany } = withGermany();
  const poland = draw(sketch, 'POL', [195, 40], [320, 40], [320, 160], [205, 160]).shape;
  const ends = poland.ring.filter(node => isJunction(sketch, node));
  assert.equal(ends.length, 2);
  assert.ok(ends.every(node => !canRemove(sketch, node)));
  const index = poland.ring.findIndex((id, i) => germany.ring.includes(id) && germany.ring.includes(poland.ring[(i + 1) % poland.ring.length]));
  const edge = /** @type {[number, number]} */ ([poland.ring[index], poland.ring[(index + 1) % poland.ring.length]]);
  const node = insertNode(sketch, edge, [200, 100]);
  assert.ok(germany.ring.includes(node) && poland.ring.includes(node));
  const before = [areaOf(sketch, germany), areaOf(sketch, poland)];
  sketch.nodes[node] = [230, 100];
  assert.ok(areaOf(sketch, germany) > before[0] + 500);
  assert.ok(areaOf(sketch, poland) < before[1] - 500);
  assert.ok(removeNode(sketch, node));
  assert.ok(!germany.ring.includes(node) && !poland.ring.includes(node));
  assert.equal(sketch.nodes[node], undefined);
});

test('deleting a country keeps the border its neighbour uses', () => {
  const { sketch, germany } = withGermany();
  const poland = draw(sketch, 'POL', [195, 40], [320, 40], [320, 160], [205, 160]).shape;
  const size = areaOf(sketch, poland);
  deleteShape(sketch, germany);
  assert.deepEqual(sketch.shapes, [poland]);
  near(areaOf(sketch, poland), size, 0.05);
  assert.ok(sketch.curves.every(({ country }) => country === 'POL'));
  assert.deepEqual(new Set(Object.keys(sketch.nodes).map(Number)), new Set(poland.ring));
  deleteShape(sketch, poland);
  assert.deepEqual([sketch.nodes, sketch.curves], [{}, []]);
});

const { center, countries } = JSON.parse(await readFile(new URL('../src/datasets/europe-shapes/files/countries.json', import.meta.url), 'utf8'));
const projection = geoAzimuthalEqualArea().rotate([-center[0], -center[1]]).scale(6371).translate([0, 0]);
/** @type {Map<string, import('../src/views/country-sketch/compare.mjs').Country>} */
const byCode = new Map(countries.map(country => [country.code, country]));
const country = code => /** @type {import('../src/views/country-sketch/compare.mjs').Country} */ (byCode.get(code));
const open = ring => ring.slice(0, -1);
/** A country drawn as it is, through `change`. */
const drawn = (code, change = point => point, order = country(code).parts.map((_, index) => index)) =>
  ({ country: country(code), rings: order.map(part => open(country(code).parts[part].ring).map(change)) });
const among = false;
const canvas = ([x, y]) => [x / 4 + 300, y / 4 + 200];

test('the fit undoes the place and scale of the canvas, and true outlines score full marks', () => {
  const codes = ['DEU', 'FRA', 'ITA', 'RUS', 'LUX', 'MCO', 'VAT'];
  const { fit, drawn: matched } = matchSketch(codes.map(code => drawn(code, canvas)), projection);
  near(fit.scale, 4, 1e-6);
  near(-fit.x, 1200, 1e-6);
  near(-fit.y, 800, 1e-6);
  for (const entry of matched) {
    const result = rate(entry, fit, among);
    assert.equal(result.score, 2, entry.country.code);
    assert.ok(result.match > 0.99, `${entry.country.code} ${result.match}`);
  }
});

test('a lone country is rated by its shape', () => {
  const { fit, drawn: [entry] } = matchSketch([drawn('POL', ([x, y]) => [x / 9 - 70, y / 9])], projection);
  const result = rate(entry, fit, true);
  assert.equal(result.score, 2);
  assert.match(remarks(result, { alone: true, radius: 300, direction: [0, 0] }), /^The shape is close\.$/);
});

test('parts match in any drawing order, and one part alone finds its place', () => {
  for (const order of [[0, 1, 2], [2, 0, 1], [1, 2, 0]]) {
    const { drawn: [italy] } = matchSketch([drawn('ITA', canvas, order), drawn('FRA', canvas)], projection);
    assert.deepEqual(italy.matches.map(({ part }) => part), order);
    const { drawn: [lone] } = matchSketch([drawn('ITA', canvas, order)], projection);
    assert.deepEqual(lone.matches.map(({ part }) => part), order);
  }
  const { fit, drawn: [, , italy] } = matchSketch([drawn('FRA', canvas), drawn('DEU', canvas), drawn('ITA', canvas, [1])], projection);
  assert.deepEqual(italy.matches.map(({ part }) => part), [1]);
  assert.equal(rate(italy, fit, among).missing, 2);
});

test('distortion lowers the score', () => {
  const others = ['DEU', 'FRA', 'ESP', 'ITA', 'CZE'].map(code => drawn(code, canvas));
  /** Rates Poland after a change about its middle. */
  const poland = change => {
    const [cx, cy] = centroid(open(country('POL').parts[0].ring));
    const { fit, drawn: all } = matchSketch([...others, drawn('POL', ([x, y]) => {
      const [dx, dy] = change(x - cx, y - cy);
      return canvas([cx + dx, cy + dy]);
    })], projection);
    return rate(/** @type {import('../src/views/country-sketch/compare.mjs').Drawn} */ (all.at(-1)), fit, among);
  };
  const wobbly = poland((x, y) => [x * (1 + 0.06 * Math.sin(y / 60)), y * (1 + 0.06 * Math.cos(x / 50))]);
  assert.ok(wobbly.score > 0, `wobbly ${wobbly.match}`);
  const large = poland((x, y) => [x * 1.5, y * 1.5]);
  assert.ok(large.match < wobbly.match && large.size > 1.8);
  const moved = poland((x, y) => [x + 500, y]);
  assert.ok(moved.offset[0] > 300 && moved.score < 2, `moved ${moved.match}`);
  const bad = poland((x, y) => [x * 3 + 900, y * 0.5 - 500]);
  assert.ok(bad.score < 0, `bad ${bad.match}`);
  assert.match(remarks(bad, { alone: false, radius: 300, direction: bad.offset }), /km too far (north)?east\. The shape is off\./);
});

test('one country in the wrong corner does not spoil the others', () => {
  const codes = ['FRA', 'DEU', 'POL', 'ESP', 'SWE'];
  for (const code of ['SMR', 'ITA']) {
    const { fit, drawn: all } = matchSketch([...codes.map(other => drawn(other, canvas)), drawn(code, ([x, y]) => canvas([x + 2500, y - 1500]))], projection);
    const results = all.map(entry => rate(entry, fit, among));
    assert.ok(results.slice(0, -1).every(({ match }) => match > 0.97), `${code}: ${results.map(({ match }) => match)}`);
    assert.ok(/** @type {number} */ (results.at(-1)?.score) < 0);
  }
});

test('Russia counts west of the Urals, drawn whole or only that far, on any usual map', () => {
  const russia = country('RUS');
  assert.ok(russia.limit);
  const west = cutRing(open(russia.parts[0].ring), russia.limit.line);
  near(signedArea(west), 3.95e6, 0.01);
  const ural = /** @type {Point} */ (projection([60.6, 56.8]));
  assert.ok(pointInRing(/** @type {Point} */ (projection([56.2, 58])), west), 'Perm');
  assert.ok(!pointInRing(ural, west), 'Yekaterinburg');

  const upright = geoAzimuthalEqualArea().rotate([-95, -62]).scale(6371).translate([0, 0]);
  const conic = geoConicConformal().parallels([40, 60]).rotate([-20, 0]).scale(6371);
  const neighbours = ['FRA', 'DEU', 'POL', 'UKR', 'SWE', 'FIN'];
  for (const map of [projection, conic, upright]) {
    const redrawn = point => /** @type {Point} */ (map(projection.invert(point)));
    for (const ring of [open(russia.parts[0].ring), west]) {
      const entry = { country: russia, rings: [ring.map(redrawn)] };
      const alone = matchSketch([entry], projection);
      const lone = rate(alone.drawn[0], alone.fit, true);
      if (map !== conic) assert.equal(lone.score, 2, `alone ${lone.match}`);
      if (map === upright) continue;
      const { fit, drawn: all } = matchSketch([...neighbours.map(code => drawn(code, redrawn)), entry], projection);
      const last = /** @type {import('../src/views/country-sketch/compare.mjs').Drawn} */ (all.at(-1));
      const result = rate(last, fit, among);
      assert.ok(result.match > (map === projection ? 0.97 : 0.75), `among others ${result.match}`);
    }
  }
});

test('a morph starts at the sketch, ends at the real outline and pairs matching places', () => {
  const real = open(country('ITA').parts[0].ring);
  const sketch = real.filter((_, index) => index % 5 === 0).toReversed();
  const [from, to] = pairOutlines(sketch, real);
  assert.equal(from.length, to.length);
  const distinct = points => new Set(points.map(String));
  assert.deepEqual(distinct(from), distinct(sketch));
  assert.deepEqual(distinct(to), distinct(real));
  near(Math.abs(signedArea(from)), Math.abs(signedArea(sketch)), 1e-9);
  near(Math.abs(signedArea(to)), Math.abs(signedArea(real)), 1e-9);
  const farthest = Math.max(...from.map((point, index) => Math.hypot(point[0] - to[index][0], point[1] - to[index][1])));
  assert.ok(farthest < 120, `${farthest} km`);
});

test('the Europe dataset has the countries, shapes and colours the view expects', () => {
  assert.equal(countries.length, 47);
  assert.equal(new Set(countries.map(({ wikidata }) => wikidata)).size, 47);
  const several = Object.fromEntries(countries.filter(({ parts }) => parts.length > 1).map(({ code, parts }) => [code, parts.length]));
  assert.deepEqual(several, { DNK: 2, FRA: 2, GBR: 2, GRC: 2, ITA: 3, RUS: 2, TUR: 2 });
  const corners = new Map(countries.map(({ code, parts }) => [code, new Set(parts.flatMap(({ ring }) => ring.map(String)))]));
  let borders = 0;
  for (const { code, wikidata, color, parts } of countries) {
    assert.match(wikidata, /^Q\d+$/);
    for (const { name, ring } of parts) {
      assert.deepEqual(ring[0], ring.at(-1), code);
      assert.ok(ring.length > 4 && signedArea(open(ring)) > 0, code);
      assert.ok(name || parts.length === 1, code);
    }
    for (const other of countries) {
      if (other.code <= code || ![...corners.get(code)].some(corner => corners.get(other.code).has(corner))) continue;
      borders++;
      assert.notEqual(other.color, color, `${code} and ${other.code}`);
    }
  }
  assert.ok(borders > 70, `${borders} borders`);
  const holds = (code, point) => country(code).parts.some(({ ring }) => pointInRing(/** @type {Point} */ (projection(point)), ring));
  assert.ok(holds('UKR', [34.2, 45.2]) && !holds('RUS', [34.2, 45.2]), 'Crimea');
  assert.ok(holds('CYP', [33.6, 35.3]), 'Northern Cyprus');
  assert.ok(holds('RUS', [-175, 66.5]) && holds('RUS', [100, 60]), 'both sides of 180°');
});
