// Compares a sketch with the real map. A blank canvas has no scale and no
// place, so the sketch as a whole is first moved and scaled, never rotated,
// to fit best. Real outlines are in kilometres in an equal-area projection.
import { geoAzimuthalEqualArea } from 'd3';
import { ringsOverlap } from 'theadoc/sketch';
import { centroid, cutRing, distance, lengthOf, mix, signedArea } from './curve.mjs';

/**
 * @typedef {import('./curve.mjs').Point} Point
 * Only what lies right of the `limit` line, seen along it, is compared.
 * @typedef {{
 *   code: string, name: string, wikidata: string, region: string, color: string,
 *   limit?: { name: string, line: [Point, Point] }, parts: { name: string, ring: Point[] }[],
 * }} Country
 * Moves a drawn point onto the real map, turning it by `turn` radians first.
 * @typedef {{ scale: number, x: number, y: number, turn?: number }} Fit
 * A drawn outline and the index of the real part it stands for.
 * @typedef {{ ring: Point[], part: number }} Match
 * `uprights` are maps of its own the country may be drawn as, too.
 * @typedef {{ country: Country, matches: Match[], uprights: Upright[] }} Drawn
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

/** @typedef {{ country: Country, rings: Point[][] }} Entry */

/** @param {Entry[]} sketch @returns {{ fit: Fit, drawn: Drawn[] }} */
function matchParts(sketch) {
  /** @param {(entry: Entry, parts: number[]) => number} cost @returns {Drawn[]} */
  const assign = cost => sketch.map(entry => {
    const all = assignments(entry.rings.length, entry.country.parts.map((_, index) => index));
    const [best] = all.map(parts => ({ parts, cost: cost(entry, parts) })).sort((a, b) => a.cost - b.cost);
    return { country: entry.country, uprights: [], matches: entry.rings.map((ring, index) => ({ ring, part: best.parts[index] })) };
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

/** The part of a country that is compared. @param {Country} country @returns {Country} */
function withinLimit(country) {
  const { limit, parts } = country;
  return limit ? { ...country, parts: parts.map(({ name, ring }) => ({ name, ring: cutRing(ring, limit.line) })) } : country;
}

/** Cuts drawn outlines at a line on the map. One entirely beyond it stays, to be found in the wrong place. @param {Point[][]} rings @param {Fit} fit @param {[Point, Point]} line */
const cutDrawn = (rings, fit, line) => rings.map(ring => {
  const placed = ring.map(point => place(fit, point));
  const cut = cutRing(placed, line);
  // Only what is cut changes, so an outline that ends before the line stays as drawn.
  if (cut.length < 3 || placed.every((point, index) => point === cut[index])) return ring;
  return cut.map(([x, y]) => /** @type {Point} */ ([(x - fit.x) / fit.scale, (y - fit.y) / fit.scale]));
});

/**
 * Finds which real part each outline stands for, whatever the drawing order,
 * and fits the whole sketch to the map. Of a country with a limit, only the
 * part within it remains, in the result's country as in its outlines. The
 * learner may have drawn all of it or stopped there.
 * @param {Entry[]} sketch @param {import('d3').GeoProjection} projection of the real outlines
 * @returns {{ fit: Fit, drawn: Drawn[] }}
 */
export function matchSketch(sketch, projection) {
  const others = sketch.filter(({ country }) => !country.limit);
  // The other countries show where the limit is in the sketch.
  const fit = others.length ? matchParts(others).fit : undefined;
  const result = matchParts(sketch.map(({ country, rings }) => {
    if (!country.limit) return { country, rings };
    const within = withinLimit(country);
    if (fit) return { country: within, rings: cutDrawn(rings, fit, country.limit.line) };
    // Alone, it is whichever it looks like more: the whole country or the part within the limit.
    const [{ matches }] = matchParts([{ country, rings }]).drawn;
    const whole = uprightOf(country, projection, within.parts[0].ring);
    const outlines = (/** @type {Country} */ { parts }) => parts.map(({ ring }) => ring);
    const readings = [
      { parts: outlines(within), line: undefined }, ...uprightsOf(country, projection).map(({ parts }) => ({ parts, line: undefined })),
      { parts: outlines(country), line: country.limit.line }, ...(whole ? [whole] : []),
    ].map(({ parts, line }) => ({ parts, line, likeness: likeness(matches, parts) }));
    const { parts, line } = readings.reduce((best, reading) => reading.likeness > best.likeness ? reading : best);
    return { country: within, rings: line ? cutDrawn(rings, ownFit(matches, parts), line) : rings };
  }));
  for (const [index, entry] of result.drawn.entries()) entry.uprights = uprightsOf(sketch[index].country, projection);
  return result;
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
  // A few hundred points are plenty for the grid, and Russia has thousands.
  const thin = (/** @type {Point[]} */ ring) => ring.filter((_, index) => index % Math.ceil(ring.length / 400) === 0);
  const cells = ringsOverlap(matches.map(({ ring }) => thin(ring).map(point => place(fit, point))), parts.map(thin), 64);
  return cells.either ? cells.both / cells.either : 0;
}

/**
 * A country on a map of its own, with north up, and how far the sketch's map
 * turns it, clockwise in radians.
 * @typedef {{ parts: Point[][], turn: number, line?: [Point, Point] }} Upright
 */

/** Turns smaller than this, in radians, nobody sees. */
const LEAST_TURN = 0.15;
/** Where north points at a place on a map, clockwise from up in radians. @param {import('d3').GeoProjection} projection @param {Point} place */
function northAt(projection, [lon, lat]) {
  const [x, y] = /** @type {Point} */ (projection([lon, lat]));
  const [nx, ny] = /** @type {Point} */ (projection([lon, lat + 0.1]));
  return Math.atan2(nx - x, y - ny);
}

/**
 * @param {Country} country @param {import('d3').GeoProjection} projection of the real outlines
 * @param {Point[]} compared the outline whose turn matters @returns {Upright | undefined} if the map turns it
 */
function uprightOf({ parts, limit }, projection, compared) {
  const ground = (/** @type {Point} */ point) => /** @type {Point} */ (projection.invert?.(point));
  const [lon, lat] = ground(centroid(parts[0].ring));
  const own = geoAzimuthalEqualArea().rotate([-lon, -lat]).scale(projection.scale()).translate([0, 0]);
  const at = ground(centroid(compared));
  const turn = northAt(projection, at) - northAt(own, at);
  if (Math.abs(turn) < LEAST_TURN) return;
  const move = (/** @type {Point} */ point) => /** @type {Point} */ (own(ground(point)));
  return { turn, parts: parts.map(({ ring }) => ring.map(move)), line: limit && [move(limit.line[0]), move(limit.line[1])] };
}

/**
 * The maps a country may be drawn as instead of bent along with the sketch's:
 * one centred on what is compared of it, and one on the whole country, which
 * tilts a part of it differently.
 * @param {Country} country @param {import('d3').GeoProjection} projection @returns {Upright[]}
 */
function uprightsOf(country, projection) {
  const within = withinLimit(country);
  const part = uprightOf({ ...within, limit: undefined }, projection, within.parts[0].ring);
  const whole = country.limit && uprightOf(country, projection, within.parts[0].ring);
  const line = whole?.line;
  return [...(part ? [part] : []), ...(whole && line ? [{ turn: whole.turn, parts: whole.parts.map(ring => cutRing(ring, line)) }] : [])];
}

/** The share of the best match from which a country scores 2, 1 and -1. */
const THRESHOLDS = /** @type {const} */ ([[0.84, 2], [0.66, 1], [0.45, -1]]);

/**
 * How well a country was drawn: its shape, and its size and place relative to
 * the others. Drawn alone it has neither, so only the shape counts.
 * The projection turns and bends countries far from its centre, Russia above
 * all. One drawn as on its own map is as right as one bent along.
 * @param {Drawn} drawn @param {Fit} fit @param {boolean} alone
 * @returns {Result}
 */
export function rate({ country, matches, uprights }, fit, alone) {
  const parts = country.parts.map(({ ring }) => ring);
  const real = measure(matches.map(({ part }) => parts[part]));
  const placed = measure(matches.map(({ ring }) => ring.map(point => place(fit, point))));
  const { shape, turn } = [{ parts, turn: 0 }, ...uprights].map(outline => ({ shape: likeness(matches, outline.parts), turn: outline.turn }))
    .reduce((best, reading) => reading.shape > best.shape ? reading : best);
  const own = ownFit(matches, parts, turn);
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
