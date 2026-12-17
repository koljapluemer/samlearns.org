// Compares a sketch with the real map. A blank canvas has no scale and no
// place, so the sketch as a whole is first moved and scaled, never rotated,
// to fit best. Real outlines are in kilometres in an equal-area projection.
import { geoAzimuthalEqualArea } from 'd3';
import { ringsOverlap } from 'theadoc/globe';
import { centroid, distance, lengthOf, mix, signedArea } from './curve.mjs';

/**
 * @typedef {import('./curve.mjs').Point} Point
 * @typedef {{ code: string, name: string, wikidata: string, region: string, color: string, parts: { name: string, ring: Point[] }[] }} Country
 * Moves a drawn point onto the real map, turning it by `turn` radians first.
 * @typedef {{ scale: number, x: number, y: number, turn?: number }} Fit
 * A drawn outline and the index of the real part it stands for.
 * @typedef {{ ring: Point[], part: number }} Match
 * @typedef {{ country: Country, matches: Match[] }} Drawn
 * @typedef {{ match: number, score: -2 | -1 | 1 | 2, shape: number, size: number, offset: Point, missing: number, own: Fit }} Result
 * `own` lays the country by itself over its real outline.
 */

/** @param {Fit} fit @param {Point} point @returns {Point} */
export const place = ({ scale, x, y, turn = 0 }, point) => [
  (point[0] * Math.cos(turn) - point[1] * Math.sin(turn)) * scale + x,
  (point[0] * Math.sin(turn) + point[1] * Math.cos(turn)) * scale + y,
];

const areaOf = (/** @type {Point[]} */ ring) => Math.abs(signedArea(ring));
const sum = (/** @type {number[]} */ values) => values.reduce((total, value) => total + value, 0);

/** Where several outlines lie together, and how large they are. @param {Point[][]} rings */
function measure(rings) {
  const areas = rings.map(areaOf);
  const area = sum(areas);
  const centers = rings.map(centroid);
  const at = (/** @type {0 | 1} */ axis) => sum(centers.map((center, i) => center[axis] * areas[i])) / area;
  return { area, center: /** @type {Point} */ ([at(0), at(1)]) };
}

/** Countries of this area, in km², decide the fit most. Tiny ones are placed by feel, and Russia is off by a lot even when drawn well. */
const TYPICAL_AREA = 300 ** 2;

/**
 * The move and scale that bring drawn outlines closest to their real ones.
 * The extent of each outline counts too, which gives a lone one a scale.
 * Outlines far from their place lose their say, so that one country drawn in
 * the wrong corner does not push all others off theirs.
 * @param {{ drawn: Point[], real: Point[] }[]} pairs @returns {Fit}
 */
export function bestFit(pairs) {
  const rows = pairs.map(({ drawn, real }) => {
    const area = areaOf(real);
    const weight = area / (area + TYPICAL_AREA) ** 2;
    return { drawn: centroid(drawn), real: centroid(real), drawnArea: areaOf(drawn), realArea: area, weight, trust: weight };
  });
  /** @param {'drawn' | 'real'} side @param {'drawnArea' | 'realArea'} size */
  const spread = (side, size) => {
    const total = sum(rows.map(({ trust }) => trust));
    const at = (/** @type {0 | 1} */ axis) => sum(rows.map(row => row[side][axis] * row.trust)) / total;
    const center = /** @type {Point} */ ([at(0), at(1)]);
    // A disc's mean squared distance from its centre is its area / 2π.
    return { center, size: Math.sqrt(sum(rows.map(row => row.trust * (distance(row[side], center) ** 2 + row[size] / (2 * Math.PI))))) };
  };
  /** @type {Fit} */
  let fit = { scale: 1, x: 0, y: 0 };
  for (let round = 0; round < 20; round++) {
    const drawn = spread('drawn', 'drawnArea');
    const real = spread('real', 'realArea');
    const scale = real.size / drawn.size;
    fit = { scale, x: real.center[0] - drawn.center[0] * scale, y: real.center[1] - drawn.center[1] * scale };
    for (const row of rows) {
      const off = distance(place(fit, row.drawn), row.real) / (Math.sqrt(row.realArea / Math.PI) + 200);
      row.trust = row.weight / (1 + off ** 2) ** 2;
    }
  }
  return fit;
}

/** Every way to give each of `count` drawn outlines its own real part. @param {number} count @param {number[]} parts @returns {number[][]} */
const assignments = (count, parts) => count === 0 ? [[]] : parts.flatMap(part =>
  assignments(count - 1, parts.filter(other => other !== part)).map(rest => [part, ...rest]));

/** How badly drawn outlines stand for the given parts under a fit. @param {Point[][]} rings @param {Country} country @param {number[]} parts @param {Fit} fit */
function mismatch(rings, country, parts, fit) {
  const largest = areaOf(country.parts[0].ring);
  return sum(rings.map((ring, index) => {
    const real = country.parts[parts[index]].ring;
    return distance(place(fit, centroid(ring)), centroid(real)) ** 2 / largest
      + Math.log(areaOf(ring) * fit.scale ** 2 / areaOf(real)) ** 2 / 4;
  }));
}

/**
 * Finds which real part each outline stands for, whatever the drawing order,
 * and fits the whole sketch to the map.
 * @param {{ country: Country, rings: Point[][] }[]} sketch @returns {{ fit: Fit, drawn: Drawn[] }}
 */
export function matchSketch(sketch) {
  /** @param {(entry: { country: Country, rings: Point[][] }, parts: number[]) => number} cost @returns {Drawn[]} */
  const assign = cost => sketch.map(entry => {
    const all = assignments(entry.rings.length, entry.country.parts.map((_, index) => index));
    const [best] = all.map(parts => ({ parts, cost: cost(entry, parts) })).sort((a, b) => a.cost - b.cost);
    return { country: entry.country, matches: entry.rings.map((ring, index) => ({ ring, part: best.parts[index] })) };
  });
  const pairs = (/** @type {Drawn[]} */ drawn) => drawn.flatMap(({ country, matches }) =>
    matches.map(({ ring, part }) => ({ drawn: ring, real: country.parts[part].ring })));
  // First each country by itself, where one outline alone is the main part; then again in its place on the map.
  let drawn = assign(({ country, rings }, parts) => rings.length === 1 ? parts[0]
    : mismatch(rings, country, parts, bestFit(rings.map((ring, index) => ({ drawn: ring, real: country.parts[parts[index]].ring })))));
  // One of several parts may be any of them, so it waits for the others to show its place.
  const sure = drawn.filter(({ country, matches }) => matches.length > 1 || country.parts.length === 1);
  let fit = bestFit(pairs(sure.length ? sure : drawn));
  if (sketch.length > 1) {
    drawn = assign(({ country, rings }, parts) => mismatch(rings, country, parts, fit));
    fit = bestFit(pairs(drawn));
  }
  return { fit, drawn };
}

/** The fit that lays drawn outlines over their real ones, for the shape alone. @param {Match[]} matches @param {Point[][]} parts @param {number} turn @returns {Fit} */
function ownFit(matches, parts, turn = 0) {
  const from = measure(matches.map(({ ring }) => ring));
  const to = measure(matches.map(({ part }) => parts[part]));
  const scale = Math.sqrt(to.area / from.area);
  const [x, y] = place({ scale, x: 0, y: 0, turn }, from.center);
  return { scale, x: to.center[0] - x, y: to.center[1] - y, turn };
}

/** The share of an outline's area that a drawing laid over it gets right. @param {Match[]} matches @param {Point[][]} parts */
function likeness(matches, parts) {
  const fit = ownFit(matches, parts);
  const cells = ringsOverlap(matches.map(({ ring }) => ring.map(point => place(fit, point))), parts, 64);
  return cells.either ? cells.both / cells.either : 0;
}

/**
 * A country on a map of its own, with north up, and how far the sketch's map
 * turns it, clockwise in radians.
 * @typedef {{ parts: Point[][], turn: number }} Upright
 */

/** Turns smaller than this, in radians, nobody sees. */
const LEAST_TURN = 0.15;
/** @param {Country} country @param {import('d3').GeoProjection} projection of the real outlines @returns {Upright | undefined} if the map turns the country */
export function uprightOf({ parts }, projection) {
  const ground = (/** @type {Point} */ point) => /** @type {Point} */ (projection.invert?.(point));
  const center = centroid(parts[0].ring);
  const [lon, lat] = ground(center);
  const [x, y] = /** @type {Point} */ (projection([lon, lat + 0.1]));
  const turn = Math.atan2(x - center[0], center[1] - y);
  if (Math.abs(turn) < LEAST_TURN) return;
  const own = geoAzimuthalEqualArea().rotate([-lon, -lat]).scale(projection.scale()).translate([0, 0]);
  return { turn, parts: parts.map(({ ring }) => ring.map(point => /** @type {Point} */ (own(ground(point))))) };
}

/** The share of the best match from which a country scores 2, 1 and -1. */
const THRESHOLDS = /** @type {const} */ ([[0.84, 2], [0.66, 1], [0.45, -1]]);

/**
 * How well a country was drawn: its shape, and its size and place relative to
 * the others. Drawn alone it has neither, so only the shape counts.
 * The projection turns and bends countries far from its centre, Russia above
 * all. One drawn as on its own map is as right as one bent along.
 * @param {Drawn} drawn @param {Fit} fit @param {{ alone: boolean, upright?: Upright }} context
 * @returns {Result}
 */
export function rate({ country, matches }, fit, { alone, upright }) {
  const parts = country.parts.map(({ ring }) => ring);
  const real = measure(matches.map(({ part }) => parts[part]));
  const placed = measure(matches.map(({ ring }) => ring.map(point => place(fit, point))));
  const onMap = likeness(matches, parts);
  const onItsOwn = upright ? likeness(matches, upright.parts) : 0;
  const shape = Math.max(onMap, onItsOwn);
  const own = ownFit(matches, parts, onItsOwn > onMap ? upright?.turn : 0);
  const size = placed.area / real.area;
  const offset = /** @type {Point} */ ([placed.center[0] - real.center[0], placed.center[1] - real.center[1]]);

  // Half the outline's area shared is what any blob reaches, so it earns nothing.
  const shapeScore = Math.max(0, shape * 2 - 1);
  const sizeScore = Math.sqrt(Math.min(size, 1 / size));
  // Nobody places Luxembourg to the kilometre: none left at one and a half times its radius plus 150 km.
  const placeScore = Math.max(0, 1 - Math.hypot(...offset) / (1.5 * (Math.sqrt(real.area / Math.PI) + 150)));
  // In a wrong corner of the map, even a perfect outline is no success.
  const gate = 0.6 + 0.4 * Math.min(1, placeScore / 0.3);
  const match = alone ? shapeScore : (0.45 * shapeScore + 0.25 * sizeScore + 0.3 * placeScore) * gate;
  return {
    match, own, shape, size, offset, missing: country.parts.length - matches.length,
    score: THRESHOLDS.find(([least]) => match >= least)?.[1] ?? -2,
  };
}

/** Points at even steps around a ring. @param {Point[]} ring @param {number} count */
function evenly(ring, count) {
  const closed = [...ring, ring[0]];
  const step = lengthOf(closed) / count;
  /** @type {Point[]} */
  const points = [];
  let due = 0;
  for (let i = 1; i < closed.length; i++) {
    const length = distance(closed[i - 1], closed[i]);
    while (due < length && points.length < count) {
      points.push(mix(closed[i - 1], closed[i], due / length));
      due += step;
    }
    due -= length;
  }
  while (points.length < count) points.push(closed[0]);
  return points;
}

/** @param {Point[]} ring */
function normalized(ring) {
  const center = centroid(ring);
  const scale = Math.sqrt(areaOf(ring)) || 1;
  return ring.map(([x, y]) => /** @type {Point} */ ([(x - center[0]) / scale, (y - center[1]) / scale]));
}

/**
 * Pairs the points of two outlines for a morph, so that capes move to capes.
 * Every point of both occurs, in order, so either end of the morph is exact.
 * @param {Point[]} from @param {Point[]} to @returns {[Point[], Point[]]}
 */
export function pairOutlines(from, to) {
  if (signedArea(from) * signedArea(to) < 0) from = [...from].reverse();
  const COUNT = 72;
  // The turn that lines both outlines up best, each stepped evenly.
  const [a, b] = [evenly(normalized(from), COUNT), evenly(normalized(to), COUNT)];
  let turn = 0;
  let least = Infinity;
  for (let shift = 0; shift < COUNT; shift++) {
    const cost = sum(a.map((point, index) => distance(point, b[(index + shift) % COUNT]) ** 2));
    if (cost < least) { least = cost; turn = shift; }
  }
  const target = normalized(to);
  const start = target.reduce((best, point, index) => distance(point, b[turn]) < distance(target[best], b[turn]) ? index : best, 0);
  const real = [...to.slice(start), ...to.slice(0, start + 1)];
  const drawn = [...from, from[0]];
  const [p, q] = [normalized(from), [...target.slice(start), ...target.slice(0, start + 1)]];
  p.push(p[0]);

  // Dynamic time warping: the cheapest way to walk both outlines together.
  const [rows, columns] = [p.length, q.length];
  const steps = new Uint8Array(rows * columns);
  let previous = new Float64Array(columns);
  for (let i = 0; i < rows; i++) {
    const current = new Float64Array(columns);
    for (let j = 0; j < columns; j++) {
      const both = i && j ? previous[j - 1] : i || j ? Infinity : 0;
      const down = i ? previous[j] : Infinity;
      const right = j ? current[j - 1] : Infinity;
      const cheapest = Math.min(both, down, right);
      steps[i * columns + j] = cheapest === both ? 0 : cheapest === down ? 1 : 2;
      current[j] = cheapest + distance(p[i], q[j]) ** 2;
    }
    previous = current;
  }
  /** @type {[Point[], Point[]]} */
  const pairs = [[], []];
  for (let i = rows - 1, j = columns - 1; ;) {
    pairs[0].push(drawn[i]);
    pairs[1].push(real[j]);
    if (!i && !j) break;
    const step = steps[i * columns + j];
    if (step !== 2) i--;
    if (step !== 1) j--;
  }
  return [pairs[0].reverse(), pairs[1].reverse()];
}

const COMPASS = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];

/**
 * What was off about a country, in words. `direction` is the offset as
 * [east, south] on the ground, where the projection turns it.
 * @param {Result} result @param {{ alone: boolean, radius: number, direction: Point }} context
 */
export function remarks({ size, shape, missing, offset }, { alone, radius, direction }) {
  /** @type {string[]} */
  const said = [];
  if (!alone) {
    const percent = (/** @type {number} */ value) => Math.round(value * 20) * 5;
    if (size >= 3) said.push(`about ${Math.round(size)} times too large`);
    else if (size > 1.2) said.push(`${percent(size - 1)}% too large`);
    else if (size < 1 / 1.2) said.push(`${percent(1 - size)}% too small`);
    const off = Math.hypot(...offset);
    if (off > Math.max(50, radius * 0.2)) {
      const way = COMPASS[(Math.round(Math.atan2(direction[1], direction[0]) / (Math.PI / 4)) + 8) % 8];
      said.push(`about ${off < 100 ? Math.round(off / 10) * 10 : Math.round(off / 50) * 50} km too far ${way}`);
    }
  }
  const outline = shape > 0.85 ? 'The shape is close.' : shape > 0.7 ? 'The shape is roughly right.' : 'The shape is off.';
  const text = said.length ? said.join(', ') + '.' : alone ? '' : 'Size and place are right.';
  const left = missing ? ` ${missing === 1 ? 'One part was' : `${missing} parts were`} not drawn.` : '';
  return `${text ? text[0].toUpperCase() + text.slice(1) + ' ' : ''}${outline}${left}`;
}
