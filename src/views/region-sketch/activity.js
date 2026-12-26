import { geoCentroid, geoDistance, geoOrthographic, geoPath, select } from 'd3';
import { datasetSession, history, learn, loadProblem, slot } from 'theadoc';
import { createBaseMap, createGlobeCamera } from 'theadoc/globe';
import { captureStroke, regionScore } from 'theadoc/sketch';
import { isDue } from 'theadoc/srs';
import { gradeOf, LEVELS, mapScore, remark, standings, thin } from './progress.mjs';
import { chooseRound, introduce, replay } from './round.mjs';

/**
 * @typedef {[number, number]} Coordinate
 * @typedef {{ id: string, name: string, note: string, source: string, ring: Coordinate[] }} Region
 * `hideBorders` leaves out country borders while drawing, where they would give
 * the answer away. `hint` says what the topic's outlines cover.
 * @typedef {{ frame: [Coordinate, Coordinate], regions: Region[], languageAreas: boolean, hideBorders?: boolean, hint?: string }} Topic
 * @typedef {{ region: Region, position: Coordinate, color: string }} Outline
 * @typedef {{ region: Region, points: Coordinate[], match: number, before?: number, remark: string }} Result
 * @typedef {{ region: Region, color: string, value?: string, change?: string, note: string }} Row
 * @typedef {'loading' | 'study' | 'draw' | 'feedback' | 'summary' | 'overview'} Phase
 */

/** @template {HTMLElement} T @param {string} id @returns {T} */
const node = id => /** @type {T} */ (document.getElementById(id));
const map = node('map');
const context = /** @type {CanvasRenderingContext2D} */ (/** @type {HTMLCanvasElement} */ (node('base')).getContext('2d'));
const overlay = select(/** @type {SVGSVGElement} */ (document.querySelector('#overlay')));
const regionsLayer = overlay.append('g');
const dotsLayer = overlay.append('g');
const sketchesLayer = overlay.append('g');
const labelsLayer = overlay.append('g');
const ui = {
  topic: /** @type {HTMLSelectElement} */ (node('topic')),
  heading: node('heading'), step: node('step'), message: node('message'), list: node('study-list'), overview: node('overview'),
  standing: node('standing'), levelBar: node('level-bar'), levelKey: node('level-key'),
  actions: node('actions'), primary: /** @type {HTMLButtonElement} */ (node('primary')), redraw: node('redraw'),
  metrics: node('metrics'), legend: node('legend'), feedback: { overlap: node('overlap'), size: node('size'), shape: node('shape') },
  sources: /** @type {HTMLDetailsElement} */ (node('sources')), sourceList: node('source-list'), move: node('move'),
};

const topicSlot = slot('topic');
ui.topic.replaceChildren(...topicSlot.options.map(option => new Option(option.title, option.id)));
ui.topic.value = topicSlot.current;
ui.topic.addEventListener('change', () => topicSlot.select(ui.topic.value));
topicSlot.onChange(() => { ui.topic.value = topicSlot.current; });

const PALETTE = { ocean: '#b6d8e2', land: '#f0eddd', coast: '#718e95', river: '#6b9eb1' };
const STUDY_COLORS = ['#176b59', '#934624', '#4e4b98', '#9d385b'];
const ANSWER_COLOR = '#226b59';
/** @type {Record<import('./progress.mjs').Level, { label: string, color: string }>} */
const LEVEL_STYLE = {
  weak: { label: 'Needs work', color: 'var(--weak)' }, learning: { label: 'Learning', color: 'var(--learning)' },
  known: { label: 'Known', color: 'var(--known)' }, new: { label: 'Not started', color: 'var(--new)' },
};
/** The colour of a sketch's result, by its score. @param {number} match */
const resultColor = match => gradeOf(match).score > 0 ? 'var(--known)' : 'var(--weak)';
const MAX_ZOOM = 42;
const projection = geoOrthographic().clipAngle(90).precision(0.5);
const path = geoPath(projection);
const baseMap = createBaseMap(draw);
/** @type {import('geojson').MultiLineString | undefined} */
let borders;
let width = 0, height = 0;

/** @type {Topic | undefined} */
let topic;
let topicId = '';
/** @type {Map<string, Region>} */
let regions = new Map();
/** @type {Phase} */
let phase = 'loading';
/** @type {Outline[]} */
let outlines = [];
/** @type {string[]} */
let studied = [];
/** @type {string[]} */
let round = [];
/** @type {Result[]} */
let results = [];
/** Regions shown only as a dot: not started yet. @type {Coordinate[]} */
let dots = [];
/** Sketches to compare: all of them at once, or in the overview only the selected one. @type {Map<string, Coordinate[]>} */
let compared = new Map();
/** Whether country borders would give an answer away. */
let bordersHidden = false;
let index = 0;
let movingMap = false;
let complete = false;
let focus = '';
let reviewTimer = 0;
/** @type {{ points: Coordinate[], closed: boolean }} */
let sketch = { points: [], closed: true };

const camera = createGlobeCamera(map, projection, {
  view: { lon: 79, lat: 21, k: 1 }, maxZoom: MAX_ZOOM, onChange: draw,
  // While drawing, one finger or the mouse draws; wheel and pinch still zoom.
  filter: event => !event.target.closest?.('button') && (!drawing() || event.type === 'wheel' || (event.touches?.length ?? 0) > 1),
});
const { onFront } = camera;
const drawing = () => phase === 'draw' && !movingMap;

/** @param {Coordinate[]} points @param {number} margin */
function fit(points, margin) {
  if (!width || !height || !points.length) return;
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  /** @type {Coordinate} */
  const center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const unit = geoOrthographic().rotate([-center[0], -center[1]]).scale(1).translate([0, 0]);
  const offsets = points.map(point => /** @type {Coordinate} */ (unit(point)));
  const x = Math.max(0.001, ...offsets.map(point => Math.abs(point[0])));
  const y = Math.max(0.001, ...offsets.map(point => Math.abs(point[1])));
  const wanted = Math.min(width * 0.5 / x, height * 0.5 / y) / margin;
  camera.jumpTo({ lon: center[0], lat: center[1], k: Math.max(1, Math.min(MAX_ZOOM, wanted / camera.baseScale())) });
}

function resetMap() {
  if (!topic) return;
  focus = '';
  updateFocus();
  if (phase === 'study' && outlines.length) fit(outlines.flatMap(outline => outline.region.ring), 1.4);
  else if (phase === 'summary') fit(results.flatMap(({ region, points }) => [...region.ring, ...near(region, points)]), 1.25);
  else {
    const [[west, south], [east, north]] = topic.frame;
    fit([[west, south], [west, north], [east, south], [east, north]], 1.16);
  }
}

node('zoom-in').onclick = () => camera.zoomBy(1.5, 0);
node('zoom-out').onclick = () => camera.zoomBy(1 / 1.5, 0);
node('reset').onclick = resetMap;

map.addEventListener('keydown', event => {
  if (event.target !== map) return;
  const shifts = /** @type {Record<string, Coordinate>} */ ({ ArrowUp: [0, 32], ArrowDown: [0, -32], ArrowLeft: [32, 0], ArrowRight: [-32, 0] });
  const shift = shifts[event.key];
  if (!shift) return;
  event.preventDefault();
  camera.panBy(...shift);
});

new ResizeObserver(() => {
  const first = !width || !height;
  width = map.clientWidth;
  height = map.clientHeight;
  camera.resize(width, height);
  overlay.attr('viewBox', `0 0 ${width} ${height}`);
  if (first && topic) resetMap();
  else draw();
}).observe(map);

/** @param {import('d3').GeoPath<any, any>} canvasPath */
function drawBorders(canvasPath) {
  if (!borders) return;
  context.beginPath();
  canvasPath(borders);
  context.strokeStyle = '#65797599';
  context.lineWidth = 0.85;
  context.stroke();
}

/** Country outline linework simplified for the topic-wide view. @param {import('geojson').FeatureCollection} data */
function countryLines(data) {
  const coordinates = data.features.flatMap(({ geometry }) => {
    if (geometry?.type === 'Polygon') return [geometry.coordinates[0]];
    if (geometry?.type === 'MultiPolygon') return geometry.coordinates.map(polygon => polygon[0]);
    return [];
  }).map(ring => ring.map(([lon, lat]) => [Math.round(lon * 20) / 20, Math.round(lat * 20) / 20])
    .filter(([lon, lat], i, all) => !i || lon !== all[i - 1][0] || lat !== all[i - 1][1]))
    .filter(ring => ring.length > 3);
  return /** @type {import('geojson').MultiLineString} */ ({ type: 'MultiLineString', coordinates });
}

/** @param {Region} region @returns {import('geojson').Polygon} */
const polygon = region => ({ type: 'Polygon', coordinates: [region.ring] });

function draw() {
  if (!width || !height) return;
  baseMap.draw(context, projection, { width, height, moving: camera.moving, palette: PALETTE,
    overLand: bordersHidden ? undefined : drawBorders });
  regionsLayer.selectAll('path').data(outlines).join('path')
    .attr('class', ({ region }) => region.id === focus ? 'region focused' : 'region')
    .style('fill', entry => entry.color).style('stroke', entry => entry.color)
    .attr('d', ({ region }) => path(polygon(region)));
  dotsLayer.selectAll('circle').data(dots.filter(onFront).map(at => /** @type {Coordinate} */ (projection(at)))).join('circle')
    .attr('r', 4).attr('cx', at => at[0]).attr('cy', at => at[1]);
  const strokes = [sketch.points, ...shownSketches()].filter(points => points.length > 1);
  sketchesLayer.selectAll('path').data(strokes).join('path')
    .attr('class', 'sketch')
    .attr('d', points => path({ type: 'LineString', coordinates: [...points, points[0]] }));
  /** @type {{ x: number, y: number, half: number }[]} */
  const taken = [];
  const focused = outlines.some(({ region }) => region.id === focus);
  const labels = outlines
    .filter(entry => (!focused || entry.region.id === focus) && onFront(entry.position))
    .map(entry => ({ name: entry.region.name, at: /** @type {Coordinate} */ (projection(entry.position)) }))
    .filter(({ at: [x, y] }) => x > 16 && x < width - 16 && y > 18 && y < height - 12)
    // Where many regions crowd, a name that would cover another one is left out.
    .filter(({ name, at: [x, y] }) => {
      const half = name.length * 3.6;
      if (taken.some(other => Math.abs(other.x - x) < other.half + half && Math.abs(other.y - y) < 14)) return false;
      taken.push({ x, y, half });
      return true;
    });
  labelsLayer.selectAll('text').data(labels).join('text')
    .attr('x', ({ at }) => at[0]).attr('y', ({ at }) => at[1]).text(label => label.name);
}

function shownSketches() {
  if (phase === 'overview' && !focus) return [];
  return [...compared].filter(([id]) => !focus || id === focus).map(([, points]) => points);
}

const stroke = captureStroke(map, {
  current: () => drawing() ? sketch : undefined,
  coordinate: event => camera.lonLatAt(event.clientX, event.clientY),
  update(_sketch, finished) {
    complete = finished;
    ui.primary.disabled = !complete;
    ui.redraw.hidden = !complete;
    draw();
  },
});

/** @param {boolean} enabled */
function moveMap(enabled) {
  if (enabled) stroke.cancel();
  movingMap = enabled;
  map.classList.toggle('sketching', drawing());
  ui.move.hidden = phase !== 'draw';
  ui.move.textContent = movingMap ? 'Draw outline' : 'Move map';
}

/** @param {Region} region @param {string} color @returns {Outline} */
const outlineOf = (region, color) => ({ region, color, position: geoCentroid(polygon(region)) });

/** @param {Region[]} items */
function sourcesFor(items) {
  const links = new Map(items.map(region => [region.source, topic?.languageAreas ? region.name : 'Natural Earth boundaries']));
  ui.sources.open = false;
  ui.sources.hidden = !links.size;
  ui.sourceList.replaceChildren(...Array.from(links, ([source, name]) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = source;
    link.textContent = name;
    link.target = '_blank';
    link.rel = 'noopener';
    item.append(link);
    return item;
  }));
}

function updateFocus() {
  for (const button of ui.list.querySelectorAll('button')) {
    const selected = button.dataset.region === focus;
    button.setAttribute('aria-pressed', String(selected));
    const note = /** @type {HTMLElement} */ (button.querySelector('.note'));
    note.hidden = !selected;
  }
  if (phase === 'overview') ui.legend.hidden = !shownSketches().length;
}

/** The part of a sketch near its region, so that a stray one does not zoom the map out. @param {Region} region @param {Coordinate[]} points */
function near(region, points) {
  const center = geoCentroid(polygon(region));
  return points.filter(point => geoDistance(point, center) < Math.PI / 4);
}

/** @param {string} id */
function focusOn(id) {
  if (focus === id) { resetMap(); return; }
  // A region that is not on the map is due: going there would give its place away.
  const outline = outlines.find(({ region }) => region.id === id);
  if (!outline) resetMap();
  focus = id;
  updateFocus();
  if (outline) fit([...outline.region.ring, ...near(outline.region, compared.get(id) ?? [])], 1.55);
  else draw();
}

/** @param {string} tag @param {string} className @param {string} [text] */
function element(tag, className, text = '') {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
}

/** @param {string} color */
function swatchOf(color) {
  const swatch = element('span', 'swatch');
  swatch.style.setProperty('--swatch', color);
  return swatch;
}

/** @param {Row} row */
function listItem({ region, color, value, change, note }) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.region = region.id;
  button.append(swatchOf(color), element('strong', '', region.name));
  if (value !== undefined) {
    const shown = element('span', 'value', value);
    if (change) shown.append(' ', element('span', 'change', change));
    button.append(shown);
  }
  button.append(element('span', 'note', note));
  button.onclick = () => focusOn(region.id);
  item.append(button);
  return item;
}

/** Lists regions to pick; the picked one shows its note. @param {Row[]} rows */
function listRegions(rows) {
  ui.list.classList.toggle('rows', rows.some(({ value }) => value !== undefined));
  ui.list.replaceChildren(...rows.map(listItem));
  ui.list.hidden = !rows.length;
  updateFocus();
}

/** @param {string} text */
const withHint = text => topic?.hint ? `${text} ${topic.hint}` : text;

/** @param {Phase} next */
function setPhase(next) {
  clearTimeout(reviewTimer);
  stroke.cancel();
  phase = next;
  ui.step.hidden = true;
  ui.list.hidden = true;
  ui.list.replaceChildren();
  ui.standing.hidden = true;
  ui.metrics.hidden = true;
  ui.legend.hidden = true;
  ui.redraw.hidden = true;
  ui.actions.hidden = next === 'loading';
  ui.overview.hidden = next === 'loading' || next === 'overview';
  ui.primary.hidden = false;
  ui.primary.disabled = false;
  ui.message.replaceChildren();
  sourcesFor([]);
  moveMap(false);
  focus = '';
  outlines = [];
  dots = [];
  compared = new Map();
  bordersHidden = next === 'draw' && Boolean(topic?.hideBorders);
  if (next !== 'feedback') {
    sketch = { points: [], closed: true };
    complete = false;
  }
}

const percent = (/** @type {number} */ value) => `${Math.round(value * 100)}%`;
const plural = (/** @type {number} */ count, /** @type {string} */ noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** When a date comes, in words. @param {Date} date */
function until(date) {
  const minutes = Math.max(1, Math.ceil((date.getTime() - Date.now()) / 60_000));
  const words = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (minutes < 60) return words.format(minutes, 'minute');
  if (minutes < 24 * 60) return words.format(Math.round(minutes / 60), 'hour');
  return words.format(Math.round(minutes / 60 / 24), 'day');
}

/** What can be practised now. */
function available() {
  const all = standings([...regions.keys()], history(), topicId);
  return { all, due: all.filter(({ due }) => due), fresh: introduce([...regions.keys()], replay(history(), topicId)) };
}

/** @param {import('./progress.mjs').Standing} standing */
function standingNote({ level, due, next, attempts, best }) {
  if (level === 'new') return 'Not drawn yet.';
  const matches = attempts.flatMap(({ match }) => match ?? []).slice(-4);
  return [
    due ? 'Due now, so it stays off the map until you draw it.' : `${LEVEL_STYLE[level].label}.`,
    matches.length > 1 ? `Latest sketches: ${matches.map(percent).join(', ')}.` : '',
    best !== undefined && matches.length > 1 ? `Best: ${percent(best)}.` : '',
    `Drawn ${attempts.length === 1 ? 'once' : `${attempts.length} times`}.`,
    !due && next ? `Review ${until(next)}.` : '',
  ].filter(Boolean).join(' ');
}

/**
 * The topic at a glance: the average match across its practice regions, and how
 * well each one is known. Regions that are due are listed but not shown.
 * @param {boolean} [focusHeading]
 */
function overview(focusHeading = false) {
  if (!topic) return;
  setPhase('overview');
  const { all, due, fresh } = available();
  const drawn = all.filter(({ level }) => level !== 'new');
  ui.heading.textContent = `${percent(mapScore(all))} average match`;
  const next = Math.min(...all.map(entry => entry.due ? Infinity : entry.next?.getTime() ?? Infinity));
  ui.message.textContent = [
    `${drawn.length} of ${plural(all.length, 'practice region')} drawn.`,
    drawn.length < all.length ? 'Regions not drawn yet count as 0%.' : '',
    due.length ? `${due.length} due for review.` : fresh.length ? '' : `You’re caught up. Next review ${until(new Date(next))}.`,
  ].filter(Boolean).join(' ');

  const counts = LEVELS.map(level => ({ ...LEVEL_STYLE[level], level, count: all.filter(entry => entry.level === level).length }));
  // The bar fills from the left with what is known best.
  ui.levelBar.replaceChildren(...['known', 'learning', 'weak', 'new'].flatMap(level => {
    const { count, color } = /** @type {typeof counts[number]} */ (counts.find(entry => entry.level === level));
    if (!count) return [];
    const part = document.createElement('span');
    part.style.flex = String(count);
    part.style.setProperty('--swatch', color);
    return [part];
  }));
  ui.levelKey.replaceChildren(...['known', 'learning', 'weak', 'new'].map(level => {
    const { count, color, label } = /** @type {typeof counts[number]} */ (counts.find(entry => entry.level === level));
    const item = document.createElement('li');
    item.append(swatchOf(color), `${label} `, element('b', '', String(count)));
    return item;
  }));
  ui.standing.hidden = false;

  const regionOf = (/** @type {string} */ id) => /** @type {Region} */ (regions.get(id));
  const shown = drawn.filter(entry => !entry.due);
  outlines = shown.map(({ id, level }) => outlineOf(regionOf(id), LEVEL_STYLE[level].color));
  dots = all.filter(({ level }) => level === 'new').map(({ id }) => geoCentroid(polygon(regionOf(id))));
  compared = new Map(shown.flatMap(({ id, attempts }) => {
    const points = attempts.at(-1)?.sketch;
    return points ? [[id, points]] : [];
  }));
  bordersHidden = Boolean(topic.hideBorders && due.length);
  const rank = (/** @type {typeof all[number]} */ entry) => entry.due ? -1 : LEVELS.indexOf(entry.level);
  listRegions([...all].sort((a, b) => rank(a) - rank(b)).map(entry => ({
    region: regionOf(entry.id), color: LEVEL_STYLE[entry.level].color,
    value: entry.latest === undefined ? '' : percent(entry.latest), change: entry.due ? 'due' : '',
    note: standingNote(entry),
  })));

  ui.primary.hidden = !due.length && !fresh.length;
  ui.actions.hidden = ui.primary.hidden;
  ui.primary.textContent = fresh.length ? drawn.length ? 'Continue' : 'Start' : 'Start review';
  if (Number.isFinite(next)) reviewTimer = window.setTimeout(refreshOverview, Math.max(1000, Math.min(next - Date.now() + 50, 2_147_483_647)));
  resetMap();
  if (focusHeading) ui.heading.focus();
}

/** A region came due while the overview was open. It keeps the keyboard's place and the map's view. */
function refreshOverview() {
  const { view } = camera;
  const at = { ...view };
  const selected = focus;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.region : undefined;
  overview();
  if (selected && outlines.some(({ region }) => region.id === selected)) {
    focus = selected;
    updateFocus();
  }
  // Staying zoomed in on a region that just came due would give its place away.
  if (!selected || focus) camera.jumpTo(at);
  if (active) /** @type {HTMLElement | null} */ (ui.list.querySelector(`[data-region="${CSS.escape(active)}"]`))?.focus({ preventScroll: true });
}

/** @param {boolean} [focusHeading] */
function study(focusHeading = false) {
  if (!topic) return;
  const { due, fresh } = available();
  if (!fresh.length && !due.length) { overview(focusHeading); return; }
  studied = fresh;
  // Without new regions there is nothing to look at first.
  if (!studied.length) { beginRound(); return; }
  setPhase('study');
  ui.heading.textContent = 'Study these regions';
  ui.message.textContent = topic.languageAreas
    ? 'Approximate traditional language areas. Select a language to zoom in.'
    : withHint('Select a region to take a closer look.');
  outlines = studied.map((id, i) => outlineOf(/** @type {Region} */ (regions.get(id)), STUDY_COLORS[i]));
  listRegions(outlines.map(({ region, color }) => ({ region, color, note: region.note })));
  sourcesFor(outlines.map(entry => entry.region));
  ui.primary.textContent = 'Got it, Practice';
  resetMap();
  if (focusHeading) ui.heading.focus();
}

function beginRound() {
  round = chooseRound([...regions.keys()], studied, replay(history(), topicId));
  if (!round.length) { overview(true); return; }
  index = 0;
  results = [];
  exercise();
}

function exercise() {
  if (index >= round.length) { summary(); return; }
  setPhase('draw');
  const region = /** @type {Region} */ (regions.get(round[index]));
  ui.heading.textContent = topic?.languageAreas ? `Draw the area for ${region.name}` : `Draw ${region.name}`;
  ui.message.textContent = withHint('Draw the outline in one stroke.');
  ui.step.textContent = `Exercise ${index + 1} of ${round.length}`;
  ui.step.hidden = false;
  ui.primary.textContent = 'Check sketch';
  ui.primary.disabled = true;
  resetMap();
  ui.heading.focus();
}

function check() {
  if (!complete) return;
  const region = /** @type {Region} */ (regions.get(round[index]));
  const { score, iou, size, shape } = regionScore(sketch.points, [region.ring]);
  // Graded as shown, so that 50% is never below half.
  const match = Math.round(score * 100) / 100;
  const grade = gradeOf(match);
  const before = standings([region.id], history(), topicId)[0].latest;
  const points = thin(sketch.points);
  learn({ score: grade.score, data: { topic: topicId, region: region.id, match, sketch: points } });
  const said = remark(sketch.points, region.ring, shape);
  results.push({ region, points: sketch.points, match, before, remark: said });

  setPhase('feedback');
  outlines = [outlineOf(region, ANSWER_COLOR)];
  ui.step.textContent = `${region.name}, ${index + 1} of ${round.length}`;
  ui.step.hidden = false;
  ui.heading.textContent = `${grade.label}: ${percent(match)} match`;
  ui.message.textContent = said;
  ui.feedback.overlap.textContent = percent(iou);
  ui.feedback.size.textContent = percent(size);
  ui.feedback.shape.textContent = percent(shape);
  ui.metrics.hidden = false;
  ui.legend.hidden = false;
  sourcesFor([region]);
  ui.primary.textContent = index + 1 === round.length ? 'Finish round' : 'Next exercise';
  fit([...region.ring, ...near(region, sketch.points)], 1.35);
  ui.primary.focus();
}

/** The change since the last sketch of a region, in points. @param {Result} result */
function changeOf({ match, before }) {
  if (before === undefined) return '';
  const change = Math.round(match * 100) - Math.round(before * 100);
  return change > 0 ? `+${change}` : change < 0 ? `−${-change}` : '±0';
}

/** The round's sketches together on the map, and what each was worth. */
function summary() {
  setPhase('summary');
  const { all, due, fresh } = available();
  const mean = results.reduce((total, { match }) => total + match, 0) / results.length;
  const recalled = results.filter(({ match }) => gradeOf(match).score > 0).length;
  ui.step.textContent = 'Round complete';
  ui.step.hidden = false;
  ui.heading.textContent = `This round: ${percent(mean)} match`;
  const drawn = all.filter(({ level }) => level !== 'new').length;
  ui.message.textContent = `${recalled} of ${results.length} recalled. Across all ${plural(all.length, 'practice region')}: ${percent(mapScore(all))} average match, ${drawn} of ${all.length} drawn so far.`;
  outlines = results.map(({ region, match }) => outlineOf(region, resultColor(match)));
  compared = new Map(results.map(({ region, points }) => [region.id, points]));
  ui.legend.hidden = false;
  listRegions(results.map(result => {
    const next = all.find(({ id }) => id === result.region.id)?.next;
    return {
      region: result.region, color: resultColor(result.match), value: percent(result.match), change: changeOf(result),
      note: `${gradeOf(result.match).label}. ${result.remark}${next ? ` Review ${until(next)}.` : ''}`,
    };
  }));
  ui.primary.textContent = due.length || fresh.length ? 'Next round' : 'See overview';
  resetMap();
  ui.heading.focus();
}

ui.primary.onclick = () => {
  if (phase === 'study') beginRound();
  else if (phase === 'draw') check();
  else if (phase === 'feedback') { index++; exercise(); }
  else if (phase === 'summary' || phase === 'overview') study(true);
};

ui.overview.onclick = () => overview(true);

ui.redraw.onclick = () => {
  sketch.points = [];
  complete = false;
  ui.redraw.hidden = true;
  ui.primary.disabled = true;
  moveMap(false);
  map.focus();
  draw();
};

ui.move.onclick = () => moveMap(!movingMap);

datasetSession({
  slots: { topic: 'required', base: 'optional', borders: 'optional' },
  async load({ topic: pack, base, borders: bordersPack }) {
    const [data, countries] = await Promise.all([
      /** @type {import('theadoc').Pack} */ (pack).json('regions.json'),
      bordersPack?.json('map.geo.json').catch(() => undefined),
      baseMap.use(base),
    ]);
    return { data: /** @type {Topic} */ (data), id: topicSlot.current, countries };
  },
  start({ data, id, countries }) {
    topic = data;
    topicId = id;
    regions = new Map(topic.regions.map(region => [region.id, region]));
    borders = countries ? countryLines(countries) : undefined;
    // A newcomer starts with the first regions, everyone else with where they stand.
    if (replay(history(), topicId).size) overview();
    else study();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      setPhase('loading');
      topic = undefined;
      ui.heading.textContent = 'Loading map…';
      draw();
    } else if (status.state === 'error') {
      ui.heading.textContent = 'Could not load topic';
      ui.message.replaceChildren(loadProblem(status, 'Could not load these regions.'));
    }
  },
});
