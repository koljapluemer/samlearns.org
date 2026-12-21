// What a sketch is worth, and what past sketches say about each region of a
// topic. Pure, so tests can check it.
import { geoArea, geoCentroid } from 'd3';
import { distanceKm } from 'theadoc/globe';
import { isDue } from 'theadoc/srs';
import { replay } from './round.mjs';

/**
 * @typedef {import('theadoc').LearningEvent} LearningEvent
 * @typedef {import('theadoc/srs').Card} Card
 * @typedef {[number, number]} Coordinate
 * @typedef {{ label: string, score: -2 | 1 | 2, least: number }} Grade
 * @typedef {'known' | 'learning' | 'weak' | 'new'} Level
 * `match` is missing for sketches recorded before matches were kept.
 * @typedef {{ at: number, score: number, match?: number, sketch?: Coordinate[] }} Attempt
 * @typedef {{ id: string, level: Level, due: boolean, next?: Date, attempts: Attempt[], latest?: number, best?: number }} Standing
 */

/**
 * The match from which a sketch gets each grade, best first. Below half is
 * always "again": the scheduler takes -1, "hard", for a pass and would put a
 * region that was not recalled off for weeks.
 * @type {Grade[]}
 */
export const GRADES = [
  { label: 'Excellent', score: 2, least: 0.75 },
  { label: 'Good', score: 1, least: 0.5 },
  { label: 'Close', score: -2, least: 0.3 },
  { label: 'Not yet', score: -2, least: 0 },
];

/** @param {number} match 0 to 1 */
export const gradeOf = match => /** @type {Grade} */ (GRADES.find(({ least }) => match >= least) ?? GRADES.at(-1));

/** Days a memory should last before its region counts as known. */
const KNOWN_DAYS = 21;

/** The order the overview lists levels in, the ones needing work first. @type {Level[]} */
export const LEVELS = ['weak', 'learning', 'known', 'new'];

/**
 * Where the learner stands with each region, in the topic's order.
 * @param {string[]} regions @param {LearningEvent[]} entries @param {string} topic @param {Date} [now]
 * @returns {Standing[]}
 */
export function standings(regions, entries, topic, now = new Date()) {
  const cards = replay(entries, topic);
  /** @type {Map<string, Attempt[]>} */
  const attempts = new Map(regions.map(id => [id, []]));
  for (const { at, data, score } of entries) {
    if (data?.topic !== topic || score === undefined) continue;
    attempts.get(data.region)?.push({ at, score, match: data.match, sketch: data.sketch });
  }
  return regions.map(id => {
    const own = /** @type {Attempt[]} */ (attempts.get(id));
    const card = cards.get(id);
    const matches = own.flatMap(({ match }) => match ?? []);
    const last = own.at(-1);
    return {
      id, attempts: own, due: isDue(card, now), next: card?.due, latest: last?.match,
      best: matches.length ? Math.max(...matches) : undefined,
      level: !card || !last ? 'new' : last.score < 0 ? 'weak' : card.stability >= KNOWN_DAYS ? 'known' : 'learning',
    };
  });
}

/**
 * The average match across the topic's practice regions: the mean of every
 * region's latest match, 0 for those not drawn yet. Not a share of the map: a
 * topic may leave regions out, and large and small ones count the same. An old
 * sketch without a match counts with the least its score stands for.
 * @param {Standing[]} all
 */
export function mapScore(all) {
  if (!all.length) return 0;
  return all.reduce((total, { attempts, latest }) =>
    total + (latest ?? ((attempts.at(-1)?.score ?? -2) > 0 ? 0.5 : 0)), 0) / all.length;
}

/** A sketch small enough to keep with its learning event. @param {Coordinate[]} points @returns {Coordinate[]} */
export function thin(points, most = 48) {
  const step = Math.max(1, points.length / most);
  return Array.from({ length: Math.min(points.length, most) }, (_, i) => {
    const [lon, lat] = points[Math.floor(i * step)];
    return [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000];
  });
}

/** A ring as a polygon with its inside on the small side. @param {Coordinate[]} ring @returns {import('geojson').Polygon} */
function filled(ring) {
  const closed = [...ring, ring[0]];
  /** @type {import('geojson').Polygon} */
  const polygon = { type: 'Polygon', coordinates: [closed] };
  return geoArea(polygon) > 2 * Math.PI ? { type: 'Polygon', coordinates: [closed.reverse()] } : polygon;
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/**
 * What was off about a sketch, in words.
 * @param {Coordinate[]} drawn @param {Coordinate[]} ring @param {number} shape 0 to 1
 */
export function remark(drawn, ring, shape) {
  const [a, b] = [filled(drawn), filled(ring)];
  const [areaA, areaB] = [geoArea(a), geoArea(b)];
  if (drawn.length < 3 || !areaA || !areaB) return 'The sketch encloses no area.';
  /** @type {string[]} */
  const said = [];
  const size = areaA / areaB;
  if (size >= 2.5) said.push(`about ${Math.round(size)} times too large`);
  else if (size > 1.25) said.push(`${Math.round((size - 1) * 20) * 5}% too large`);
  else if (size < 0.8) said.push(`${Math.round((1 - size) * 20) * 5}% too small`);
  const [from, to] = [geoCentroid(b), geoCentroid(a)];
  const km = distanceKm(from, to);
  // Less than a quarter of the region's own radius is hardly visible.
  if (km > Math.sqrt(areaB / Math.PI) * 6371 * 0.25) {
    const east = (((to[0] - from[0] + 540) % 360) - 180) * Math.cos(from[1] * Math.PI / 180);
    const way = COMPASS[Math.round((Math.atan2(east, to[1] - from[1]) / (Math.PI / 4) + 8)) % 8];
    said.push(`about ${km < 100 ? Math.max(5, Math.round(km / 5) * 5) : Math.round(km / 50) * 50} km too far ${way}`);
  }
  const placed = said.length ? said.join(', ') + '.' : 'Size and place are right.';
  const outline = shape > 0.85 ? 'The shape is close.' : shape > 0.7 ? 'The shape is roughly right.' : 'The shape is off.';
  return `${placed[0].toUpperCase()}${placed.slice(1)} ${outline}`;
}
