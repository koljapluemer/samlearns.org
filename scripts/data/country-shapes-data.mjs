// Builds the stored file of the europe-shapes dataset from Natural Earth's
// 1:10m countries (public domain). Download
// geojson/ne_10m_admin_0_countries_deu.geojson (v5.1.2) from
// https://github.com/nvkelso/natural-earth-vector, then run:
//
//   node scripts/data/country-shapes-data.mjs <ne_10m_admin_0_countries_deu.geojson>
//
// Natural Earth's default file draws who controls an area. This is its official
// file for the German point of view, with Crimea in Ukraine and Cyprus in one
// piece. Borders are taken as they are: the script only selects landmasses,
// projects, simplifies and colours them.
//
// Coordinates are kilometres east and south of `center` in an equal-area
// projection, so areas compare directly and Russia is not cut at 180°.
import { readFile, writeFile } from 'node:fs/promises';
import { geoArea, geoAzimuthalEqualArea } from 'd3';
import mapshaper from 'mapshaper';
import { pointInRing } from 'theadoc/globe';

const [source] = process.argv.slice(2);
if (!source) throw new Error('Usage: node scripts/data/country-shapes-data.mjs <ne_10m_admin_0_countries_deu.geojson>');

/** @typedef {[number, number]} Point */

const CENTER = /** @type {Point} */ ([15, 52]);
const projection = geoAzimuthalEqualArea().rotate([-CENTER[0], -CENTER[1]]).scale(6371).translate([0, 0]);

const REGIONS = {
  'Northern Europe': ['DNK', 'EST', 'FIN', 'ISL', 'LVA', 'LTU', 'NOR', 'SWE'],
  'Western Europe': ['BEL', 'FRA', 'IRL', 'LUX', 'NLD', 'GBR'],
  'Central Europe': ['AUT', 'CZE', 'DEU', 'HUN', 'POL', 'SVK', 'SVN', 'CHE'],
  'Southern Europe': ['CYP', 'GRC', 'ITA', 'PRT', 'ESP', 'TUR'],
  'Southeastern Europe': ['ALB', 'BIH', 'BGR', 'HRV', 'KOS', 'MNE', 'MKD', 'ROU', 'SRB'],
  'Eastern Europe': ['BLR', 'MDA', 'RUS', 'UKR'],
  'Smallest states': ['AND', 'LIE', 'MLT', 'MCO', 'SMR', 'VAT'],
};

// A country is its largest landmass, plus these: every further landmass of at
// least 7000 km², apart from the Arctic, the Russian Pacific and overseas.
// Each is named, and found by a point on it.
/** @type {Record<string, { main: string, more: [string, Point][] }>} */
const PARTS = {
  DNK: { main: 'Jutland', more: [['Zealand', [11.9, 55.5]]] },
  FRA: { main: 'Mainland', more: [['Corsica', [9.1, 42.2]]] },
  GBR: { main: 'Great Britain', more: [['Northern Ireland', [-6.8, 54.6]]] },
  GRC: { main: 'Mainland', more: [['Crete', [24.9, 35.2]]] },
  ITA: { main: 'Mainland', more: [['Sicily', [14.2, 37.5]], ['Sardinia', [9.1, 40.1]]] },
  RUS: { main: 'Mainland', more: [['Kaliningrad', [21.3, 54.7]]] },
  TUR: { main: 'Anatolia', more: [['Thrace', [27.2, 41.3]]] },
};
// Natural Earth cuts landmasses at the 180° meridian; these continue there.
/** @type {Record<string, Point>} */
const ACROSS_180 = { RUS: [-175, 66.5] };
// Only the part of Russia west of the Urals is compared with a sketch. The
// outline stays whole; this line, north end first, says where to stop. It keeps
// 3.95 million km², the usual figure for European Russia.
/** @type {Record<string, { name: string, line: [Point, Point] }>} */
const LIMITS = { RUS: { name: 'west of the Urals', line: [[64.5, 69], [60, 51]] } };
const NAMES = { BIH: 'Bosnia and Herzegovina', VAT: 'Vatican City', TUR: 'Türkiye', MKD: 'North Macedonia', CZE: 'Czechia' };

const round = (/** @type {number} */ value) => Math.round(value * 1000) / 1000;

// Every colour has a contrast of at least 3 against the white canvas.
const COLORS = ['#c0392b', '#d1600a', '#947000', '#5a861d', '#1f8a4c', '#0d8587',
  '#2b7fc4', '#3a4fb8', '#7b42b5', '#b5338a', '#8a4b2a', '#5f6b73'];

/** @type {any[]} */
const features = JSON.parse(await readFile(source, 'utf8')).features;

/** Each landmass as its outer ring and holes. @param {any} feature @returns {Point[][][]} */
const landmasses = ({ geometry }) => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
/** @param {Point[][]} landmass */
const area = ([ring]) => {
  const size = geoArea({ type: 'Polygon', coordinates: [ring] });
  return Math.min(size, 4 * Math.PI - size);
};

const countries = Object.entries(REGIONS).flatMap(([region, codes]) => codes.map(code => {
  const feature = features.find(({ properties }) => properties.ADM0_A3 === code);
  if (!feature) throw new Error(`Natural Earth has no ${code}.`);
  const lands = landmasses(feature).sort((a, b) => area(b) - area(a));
  /** @param {Point} point */
  const at = point => {
    const land = lands.find(([ring]) => pointInRing(point, ring));
    if (!land) throw new Error(`${code} has no land at ${point}.`);
    return land;
  };
  const main = [lands[0], ...(ACROSS_180[code] ? [at(ACROSS_180[code])] : [])];
  return {
    code, region, name: /** @type {Record<string, string>} */ (NAMES)[code] ?? feature.properties.NAME, wikidata: feature.properties.WIKIDATAID,
    ...(LIMITS[code] ? { limit: { name: LIMITS[code].name, line: LIMITS[code].line.map(point => /** @type {Point} */ (projection(point)).map(round)) } } : {}),
    parts: [{ name: PARTS[code]?.main ?? '', lands: main },
      ...(PARTS[code]?.more ?? []).map(([name, point]) => ({ name, lands: [at(point)] }))],
  };
}));

const input = { type: 'FeatureCollection', features: countries.flatMap(({ code, parts }) => parts.flatMap(({ lands }, part) =>
  lands.map(land => ({
    type: 'Feature', properties: { id: `${code}/${part}` },
    geometry: { type: 'Polygon', coordinates: land.map(ring => ring.map(point => /** @type {Point} */ (projection(point)).map(round))) },
  })))) };
// One topology for all, so neighbours keep the same border. Smaller countries
// get finer detail to keep their shape.
const output = await mapshaper.applyCommands(
  '-i input.geojson snap snap-interval=0.02 -dissolve id '
  + "-simplify dp variable keep-shapes interval='Math.max(0.02, Math.min(this.area > 5e6 ? 6 : 2.5, Math.sqrt(this.area) * 0.01))' "
  + '-o output.geojson geojson-type=FeatureCollection precision=0.01',
  { 'input.geojson': JSON.stringify(input) },
);
const outlines = new Map(JSON.parse(output['output.geojson'].toString('utf8')).features.map((/** @type {any} */ feature) => {
  if (!feature.geometry) throw new Error(`${feature.properties.id} vanished.`);
  const lands = landmasses(feature);
  if (lands.length !== 1) throw new Error(`${feature.properties.id} came apart into ${lands.length} pieces.`);
  // Holes, such as the Vatican's, are left out: nobody is asked to draw them.
  return [feature.properties.id, lands[0][0]];
}));

const shapes = countries.map(({ parts, ...country }) => ({
  ...country, parts: parts.map(({ name }, part) => ({ name, ring: /** @type {Point[]} */ (outlines.get(`${country.code}/${part}`)) })),
}));

// Neighbours never share a colour, and other countries with the same colour
// are as far apart as possible. The countries with most neighbours choose first.
const corners = shapes.map(({ parts }) => new Set(parts.flatMap(({ ring }) => ring.map(String))));
const touching = shapes.map((_, a) => new Set(shapes.flatMap((_, b) => a !== b && [...corners[a]].some(corner => corners[b].has(corner)) ? [b] : [])));
/** @param {number} a @param {number} b */
const gap = (a, b) => {
  let nearest = Infinity;
  for (const [x, y] of shapes[a].parts[0].ring) for (const [u, v] of shapes[b].parts[0].ring) nearest = Math.min(nearest, Math.hypot(x - u, y - v));
  return nearest;
};
/** @type {Map<number, string>} */
const colors = new Map();
for (const a of shapes.map((_, index) => index).sort((x, y) => touching[y].size - touching[x].size || x - y)) {
  const rated = COLORS.map(color => ({ color, room: Math.min(Infinity, ...[...colors].filter(([, used]) => used === color)
    .map(([b]) => touching[a].has(b) ? -1 : gap(a, b))) }));
  const best = rated.reduce((left, right) => right.room > left.room ? right : left);
  if (best.room < 0) throw new Error(`No colour left for ${shapes[a].name}.`);
  colors.set(a, best.color);
}

const rows = shapes.map(({ code, name, wikidata, region, limit, parts }, index) =>
  '    ' + JSON.stringify({ code, name, wikidata, region, color: colors.get(index), limit, parts }));
await writeFile(new URL('../../src/datasets/europe-shapes/files/countries.json', import.meta.url),
  `{\n  "center": ${JSON.stringify(CENTER)},\n  "countries": [\n${rows.join(',\n')}\n  ]\n}\n`);
console.log(`Wrote ${rows.length} countries with ${shapes.flatMap(({ parts }) => parts).length} shapes.`);
