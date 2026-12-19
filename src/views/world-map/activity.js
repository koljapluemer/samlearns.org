import { easeCubicInOut, geoDistance, geoInterpolate, geoOrthographic, geoPath, pointer, pointers,
  select, timer, zoom, zoomIdentity } from 'd3';
import { datasetPicker, datasetSession, datasetSetup, history, learn, loadProblem, slot, topics } from 'theadoc';
import { dailyRequested, formatSeconds, playedDaily, seeded, shareButton, shareText, today } from 'theadoc/daily';
import { countryAnchor, countryParts, countryVisibility, fitCamera, MARKER_RADIUS, pickMarker } from './projection.ts';
import { activityFor, dailyRound, nextExercise, replay } from './scheduler.mjs';

/**
 * @typedef {import('geojson').Feature<import('geojson').Geometry, { code: string, name: string, wikidata?: string }>} Country
 * @typedef {import('geojson').FeatureCollection<import('geojson').Geometry, { code: string, name: string, wikidata?: string }>} CountryMap
 * @typedef {import('./scheduler.mjs').Exercise} Exercise
 * @typedef {{
 *   type: string, country: string, zoom?: number, panIndex?: number, options?: string[],
 *   countries?: string[], groupKey?: string, misses: Set<string>, revealed: boolean,
 * }} Question
 * @typedef {{
 *   number: number, map: string, exercises: Exercise[], starts: [number, number][], index: number,
 *   cells: string, firstTries: number, elapsed: number,
 * }} Daily
 * @typedef {import('theadoc/daily').DailyResult & { map?: string }} DailyResult
 */

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const map = node('map');
const task = node('task');
const prompt = node('prompt');
const miss = node('miss');
const answers = node('answers');
const svg = select(map).append('svg').attr('aria-label', 'Interactive world map');
const land = svg.append('g');
const ocean = svg.insert('circle', 'g').attr('fill', '#dcefff');
const addRing = () => svg.append('circle').attr('r', MARKER_RADIUS).attr('fill', 'none').attr('stroke-width', 2)
  .attr('pointer-events', 'none').attr('display', 'none');
const ring = addRing();
const missRing = addRing();
const cue = svg.append('g').attr('class', 'cue').attr('pointer-events', 'none').attr('display', 'none');
cue.append('g').html('<circle r="17"></circle><path d="M-8 0H8M1.5-6.5 8 0 1.5 6.5"></path>');
const zoomButtons = /** @type {HTMLElement} */ (document.querySelector('.zoom'));
const controls = {
  in: /** @type {HTMLButtonElement} */ (node('zoom-in')),
  out: /** @type {HTMLButtonElement} */ (node('zoom-out')),
  reset: /** @type {HTMLButtonElement} */ (node('reset')),
};
const highlight = '#3b82f6';
const success = '#22c55e';
const mistake = '#dc2626';

const dailyButton = Object.assign(document.createElement('button'), { type: 'button', id: 'daily', textContent: "Today's challenge" });
node('toolbar').append(dailyButton, datasetPicker('map', { selectable: false }));

/** @type {CountryMap | undefined} */
let geometry;
/** @type {Map<string, Country>} */
let features = new Map();
/** @type {Map<string, Country>} */
let coarseFeatures = new Map();
let gesturing = false;
let frame = 0;
/** @type {import('./scheduler.mjs').Countries} */
let countries = {};
/** @type {import('./scheduler.mjs').Groups} */
let groups = {};
let mapName = 'map';
const projection = geoOrthographic().clipAngle(90).precision(0.5);
/** @type {Exercise | undefined} */
let exercise;
/** @type {Question | undefined} */
let question;
/** @type {string | undefined} */
let lastCountry;
/** @type {string | undefined} */
let groupKey;
/** @type {string | undefined} */
let selected;
/** @type {'correct' | 'wrong' | 'revealed' | undefined} */
let feedback;
let groupIndex = 0;
let groupCount = 0;
let advancing = false;
/** @typedef {import('./projection.ts').Camera} Camera */
/** @type {Camera} */
let initial = { center: [0, 0], k: 1 };
let camera = initial;
let previous = zoomIdentity;
let maxScale = 256;
let drawnWidth = 0;
let drawnHeight = 0;
let regional = false;
let startLongitude = 0;
let startLatitude = 0;
/** @type {ReturnType<typeof timer> | undefined} */
let flight;
/** @type {Map<string, ReturnType<typeof countryParts>>} */
let parts = new Map();
/** @type {Map<string, [number, number]>} */
let anchors = new Map();
let revealed = false;
let locked = false;
/** The small countries as last drawn, for the mouse cursor. @type {import('./projection.ts').Marker[]} */
let hoverable = [];
/** @type {Map<string, HTMLButtonElement>} */
let answerButtons = new Map();
/** @type {import('theadoc').ScopedState | undefined} */
let scoped;
/** The daily being played, if any. @type {Daily | undefined} */
let daily;
/** performance.now() at which the daily's clock would have read 0. */
let dailyStartedAt = 0;

/** @param {string} code */
const countryName = code => features.get(code)?.properties.name ?? code;

const focalLength = () => Math.min(drawnWidth, drawnHeight) * 0.46;
const path = geoPath(projection);

/** The wrong country the learner just clicked on the map, if any. */
const missed = () => feedback === 'wrong' && question && !question.options ? selected : undefined;

/** Whether the question's country is marked on the map. */
const targetShown = () => Boolean(question?.options || revealed || feedback === 'correct');

/** The countries too small to hit on their own, with the question's one marked active once it is shown. */
function smallCountries() {
  /** @type {import('./projection.ts').Marker[]} */
  const found = [];
  for (const [code, polygons] of parts) {
    const { marker } = countryVisibility(projection, polygons);
    if (marker) found.push({ code, point: marker, active: targetShown() && code === question?.country });
  }
  return found;
}

function drawMarkers() {
  const target = question?.country;
  const color = feedback === 'correct' && !question?.options ? success : highlight;
  const status = target && targetShown() ? countryVisibility(projection, parts.get(target) ?? []) : undefined;
  const anchor = target && anchors.get(target);
  if (status && !status.visible && anchor) drawCue(anchor, color);
  else cue.attr('display', 'none');
  drawRing(ring, status?.marker, color);
  const wrong = missed();
  drawRing(missRing, wrong ? countryVisibility(projection, parts.get(wrong) ?? []).marker : undefined, mistake);
  hoverable = question && !question.options && !locked && !gesturing && !flight ? smallCountries() : [];
}

/** @param {typeof ring} circle @param {[number, number] | undefined} at @param {string} color */
function drawRing(circle, at, color) {
  circle.attr('display', at ? null : 'none').attr('stroke', color);
  if (at) circle.attr('cx', at[0]).attr('cy', at[1]);
}

/**
 * Points from the middle of the view to a country outside it, the way to pan.
 * Stays clear of the prompt, the answers and the zoom buttons, which lie over the map.
 * @param {[number, number]} anchor @param {string} color
 */
function drawCue(anchor, color) {
  const point = projection(anchor);
  if (!point) return;
  const x = drawnWidth / 2;
  const y = drawnHeight / 2;
  const dx = point[0] - x;
  const dy = point[1] - y;
  const bearing = Math.hypot(dx, dy) < 1e-6 ? 0 : Math.atan2(dy, dx);
  const u = Math.cos(bearing);
  const v = Math.sin(bearing);
  const margin = 28;
  const right = zoomButtons.offsetWidth ? zoomButtons.offsetLeft : drawnWidth;
  const across = (u > 0 ? right - x : x) - margin;
  const along = (v > 0 ? answers.offsetTop - y : y - task.offsetTop - task.offsetHeight) - margin;
  const reach = Math.max(0, Math.min(projection.scale() - margin, across / Math.abs(u), along / Math.abs(v)));
  cue.attr('display', null).attr('color', color)
    .attr('transform', `translate(${x + reach * u},${y + reach * v}) rotate(${bearing * 180 / Math.PI})`);
}

function syncProjection() {
  const [lon, lat] = camera.center;
  projection.rotate([-lon, -lat]).scale(focalLength() * camera.k)
    .translate([drawnWidth / 2, drawnHeight / 2]).clipExtent([[0, 0], [drawnWidth, drawnHeight]]);
}

function requestRender() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    renderCamera();
  });
}

function renderCamera() {
  if (!drawnWidth || !drawnHeight) return;
  const moving = Boolean(gesturing || flight);
  const simplified = moving && camera.k <= 4 && coarseFeatures.size > 0;
  ocean.attr('cx', drawnWidth / 2).attr('cy', drawnHeight / 2).attr('r', projection.scale());
  land.selectAll('path').attr('d', /** @param {any} feature */ feature =>
    path(simplified ? coarseFeatures.get(feature.properties.code) ?? feature : feature));
  controls.in.disabled = camera.k >= maxScale - 0.01;
  controls.out.disabled = camera.k <= 1.01;
  controls.reset.disabled = Math.abs(camera.k - initial.k) < 0.01
    && geoDistance(camera.center, initial.center) < 0.001;
  drawMarkers();
}

function stopFlight() {
  flight?.stop();
  flight = undefined;
  requestRender();
}

const zoomBehavior = zoom().clickDistance(6).scaleExtent([1, maxScale])
  .on('start', event => {
    if (!event.sourceEvent) return;
    gesturing = true;
    stopFlight();
  })
  .on('zoom', event => {
    const next = event.transform;
    let [lon, lat] = camera.center;
    if (event.sourceEvent && next.k !== previous.k) {
      const points = pointers(event.sourceEvent, svg.node());
      if (points.length) {
        const at = /** @type {[number, number]} */ ([0, 1].map(axis =>
          points.reduce((sum, point) => sum + point[axis], 0) / points.length));
        if (Math.hypot(at[0] - drawnWidth / 2, at[1] - drawnHeight / 2) < projection.scale()) {
          const place = projection.invert?.(at);
          if (place) [lon, lat] = geoInterpolate(camera.center, place)(1 - previous.k / next.k);
        }
      }
    } else if (event.sourceEvent) {
      const degrees = 180 / Math.PI / projection.scale();
      lon -= (next.x - previous.x) * degrees;
      lat += (next.y - previous.y) * degrees;
    }
    camera = { center: [lon, Math.max(-89.9, Math.min(89.9, lat))], k: next.k };
    previous = next;
    syncProjection();
    requestRender();
  })
  .on('end', event => {
    if (!event.sourceEvent) return;
    gesturing = false;
    requestRender();
  });
svg.call(/** @type {any} */ (zoomBehavior)).on('dblclick.zoom', null);

/** @param {MouseEvent} event @returns {[number, number]} */
const position = event => pointer(event, svg.node());

// Picked by position, not by an element of its own for each small country: a press starts
// a zoom gesture, which redraws the map before the click arrives.
svg.on('click', event => {
  if (!question || question.options || gesturing) return;
  const code = pickMarker(smallCountries(), position(event))
    ?? /** @type {any} */ (select(/** @type {Element} */ (event.target)).datum())?.properties?.code;
  if (code) choose(code);
});
svg.on('pointermove', event => {
  svg.style('cursor', () => pickMarker(hoverable, position(event)) ? 'pointer' : null);
});

/** @param {Camera} view */
function setCamera(view) {
  camera = view;
  svg.call(/** @type {any} */ (zoomBehavior.transform), zoomIdentity.translate(previous.x, previous.y).scale(view.k));
}

/** @param {Camera} target @param {boolean} [reveal] */
function flyTo(target, reveal = false) {
  stopFlight();
  const from = camera;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setCamera(target);
    return;
  }
  const route = geoInterpolate(from.center, target.center);
  const stages = reveal && geoDistance(from.center, target.center) > Math.PI / 3;
  const duration = stages ? 850 : 300;
  flight = timer(elapsed => {
    const step = Math.min(1, elapsed / duration);
    const turn = easeCubicInOut(stages ? Math.min(1, step / 0.6) : step);
    const zoom = easeCubicInOut(stages ? Math.max(0, (step - 0.6) / 0.4) : step);
    setCamera({ center: route(turn), k: from.k * (target.k / from.k) ** zoom });
    if (step === 1) stopFlight();
  });
}

controls.in.onclick = () => flyTo({ ...camera, k: Math.min(maxScale, camera.k * 1.5) });
controls.out.onclick = () => flyTo({ ...camera, k: Math.max(1, camera.k / 1.5) });
controls.reset.onclick = () => flyTo(initial);

function fills() {
  const wrong = missed();
  miss.textContent = wrong ? `You clicked ${countryName(wrong)}` : '';
  land.selectAll('path').attr('fill', /** @param {any} feature */ ({ properties: { code } }) => {
    if (code === wrong) return mistake;
    if (code !== question?.country || !targetShown()) return '#e6e6e6';
    return feedback === 'correct' && !question?.options ? success : highlight;
  })
    .attr('data-pickable', question && !question.options && !locked ? '' : null);
  requestRender();
}

function initialCamera() {
  if (!question) return initial;
  const fit = (/** @type {ReturnType<typeof countryParts>} */ polygons, progress = 1, pan = 4) =>
    fitCamera(polygons, drawnWidth, drawnHeight, progress, pan);
  if (question.countries) return fit(question.countries.flatMap(code => parts.get(code) ?? []));
  const progress = ((question.zoom ?? 100) - 100) / 75;
  if (progress > 0) return fit(parts.get(question.country) ?? [], progress * 0.6, question.panIndex);
  if (regional) return fit([...parts.values()].flat());
  if (question.options) {
    const anchor = anchors.get(question.country) ?? [0, 0];
    return { center: geoInterpolate(anchor, [startLongitude, startLatitude])(0.2), k: 1 };
  }
  return { center: /** @type {[number, number]} */ ([startLongitude, startLatitude]), k: 1 };
}

function draw() {
  const width = map.clientWidth;
  const height = map.clientHeight;
  if (!geometry || !width || !height || (width === drawnWidth && height === drawnHeight)) return;
  drawnWidth = width;
  drawnHeight = height;
  svg.attr('width', width).attr('height', height);
  land.selectAll('path').data(geometry.features, /** @param {any} feature */ feature => feature.properties.code)
    .join('path').attr('stroke', '#787878').attr('stroke-width', 0.65);
  initial = initialCamera();
  syncProjection();
  fills();
}

function zoomToAnswer() {
  if (!question) return;
  const polygons = parts.get(question.country) ?? [];
  const center = anchors.get(question.country);
  if (!center) return;
  const fit = fitCamera(polygons, drawnWidth, drawnHeight, 0.7);
  const target = geoDistance(fit.center, center) < Math.PI / 4 ? fit.center : center;
  flyTo({ center: target, k: fit.k }, true);
}

/** @param {string} label @param {() => void} action */
function button(label, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.onclick = action;
  answers.append(element);
  return element;
}

/** @param {'correct' | 'wrong' | 'revealed'} result */
function showFeedback(result) {
  if (!question) return;
  feedback = result;
  const first = /** @type {HTMLButtonElement | null} */ (answers.firstElementChild);
  if (result === 'revealed') {
    revealed = true;
    if (first) first.disabled = true;
    zoomToAnswer();
  }
  if (result === 'wrong' && !question.options) revealed = true;
  const choice = selected && answerButtons.get(selected);
  if (choice) {
    choice.disabled = true;
    choice.classList.add(result);
  }
  locked = result === 'correct';
  if (locked) for (const answer of answers.querySelectorAll('button')) answer.disabled = true;
  fills();
}

/** The learner picked a country, on the map or as an answer. @param {string} code */
function choose(code) {
  if (!question || locked || advancing || !exercise) return;
  locked = true;
  selected = code;
  if (question.options && (!question.options.includes(code) || question.misses.has(code))) {
    locked = false;
    return;
  }
  if (code !== question.country) {
    question.misses.add(code);
    showFeedback('wrong');
    return;
  }
  const firstTry = !question.misses.size && !question.revealed;
  const wikidata = features.get(question.country)?.properties.wikidata;
  learn({ about: [...(wikidata ? [{ ref: `wikidata:${wikidata}`, label: countryName(question.country) }] : []), ...topics],
    score: firstTry ? 1 : -1,
    data: { country: question.country, activity: activityFor(exercise), ...(daily ? { daily: daily.number } : {}) } });
  if (daily) {
    daily.cells += question.revealed ? '🟥' : question.misses.size ? '🟨' : '🟩';
    daily.firstTries += Number(firstTry);
    daily.index += 1;
    saveDaily();
  }
  showFeedback('correct');
  advancing = true;
  const signal = session?.signal;
  setTimeout(() => {
    advancing = false;
    if (!signal?.aborted) advance();
  }, 600);
}

function reveal() {
  if (!question || locked || question.options || question.revealed) return;
  question.revealed = true;
  showFeedback('revealed');
}

function advance() {
  if (exercise?.countries && groupIndex < exercise.countries.length - 1) {
    groupIndex += 1;
    present();
  } else {
    selectNext();
  }
}

function selectNext() {
  if (daily) {
    exercise = daily.exercises[daily.index];
    groupIndex = 0;
    if (exercise) present();
    else finishDaily();
    return;
  }
  exercise = nextExercise(countries, groups, replay(history()), lastCountry);
  groupIndex = 0;
  if (!exercise) {
    question = undefined;
    prompt.textContent = 'No countries are available to practice.';
    answers.replaceChildren();
    return;
  }
  groupKey = undefined;
  lastCountry = exercise.countries?.at(-1) ?? exercise.country;
  present();
}

function present() {
  if (!exercise) return;
  const { type, zoom: level, panIndex, countries: sequence } = exercise;
  const country = /** @type {string} */ (sequence ? sequence[groupIndex] : exercise.country);
  const others = sequence?.filter(code => code !== country);
  const distractor = others ? others[Math.floor(Math.random() * others.length)] : exercise.distractor;
  const options = distractor ? (Math.random() < 0.5 ? [country, distractor] : [distractor, country]) : undefined;
  const key = sequence ? `group-${groupIndex === 0 ? ++groupCount : groupCount}` : undefined;
  question = { type, country, zoom: level, panIndex, options, countries: sequence, groupKey: key,
    misses: new Set(), revealed: false };
  selected = feedback = undefined;
  locked = revealed = false;
  const name = countryName(country);
  /** @type {Record<string, string>} */
  const text = {
    'find-in-neighborhood': `Find ${name} in its neighborhood`,
    'find-on-world-map': `Find ${name} on the ${mapName}`,
    'distractor-choice': 'Which country is highlighted?',
  };
  prompt.textContent = (daily ? `#${daily.number} · ${daily.index + 1} of ${daily.exercises.length}: ` : '') + (text[type] ?? 'Which country is this?');
  answers.replaceChildren();
  answerButtons = new Map();
  if (options) {
    for (const code of options) answerButtons.set(code, button(countryName(code), () => choose(code)));
  } else {
    button('I have no idea', reveal);
  }
  stopFlight();
  if (!key || groupKey !== key) {
    // A daily starts every country from the same view for everyone.
    [startLongitude, startLatitude] = daily?.starts[daily.index] ?? [Math.random() * 360 - 180, Math.random() * 70 - 35];
    initial = initialCamera();
    setCamera(initial);
  }
  groupKey = key;
  fills();
}

// Loads the selected map, then schedules from the learner's history.
const begin = () => datasetSession({
  slots: { map: 'required' },
  async load({ map }) {
    const pack = /** @type {import('theadoc').Pack} */ (map);
    const coarsePath = 'map.coarse.geo.json';
    const [geo, content, regions, coarse] = await Promise.all([
      pack.json('map.geo.json'), pack.json('countries.json'), pack.json('groups.json'),
      pack.has(coarsePath) ? pack.json(coarsePath).catch(error => { console.warn(error); }) : undefined,
    ]);
    return { geo: /** @type {CountryMap} */ (geo), coarse: /** @type {CountryMap | undefined} */ (coarse), content, regions, regional: typeof pack.meta.from === 'string', name: typeof pack.meta.mapName === 'string' ? pack.meta.mapName : 'map' };
  },
  start({ geo, coarse, content, regions, name, regional: isRegional }, state) {
    scoped = state;
    daily = undefined;
    dailyButton.hidden = false;
    geometry = geo;
    coarseFeatures = new Map(coarse?.features.map(feature => [feature.properties.code, feature]));
    features = new Map(geo.features.map(feature => [feature.properties.code, feature]));
    countries = content;
    groups = regions;
    mapName = name;
    regional = isRegional;
    parts = new Map(geo.features.map(feature => [feature.properties.code, countryParts(feature)]));
    anchors = new Map([...parts].map(([code, polygons]) => [code, countryAnchor(polygons)]));
    drawnWidth = drawnHeight = 0;
    lastCountry = undefined;
    draw();
    if (dailyRequested()) startDaily();
    else selectNext();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      stopFlight();
      question = exercise = undefined;
      fills();
      answers.replaceChildren();
      prompt.textContent = 'Loading…';
    } else if (status.state === 'error') {
      prompt.replaceChildren(loadProblem(status, 'Could not load the map.'));
    }
  },
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
void datasetSetup('map', () => { session = begin(); });

// --- Daily ------------------------------------------------------------------

const dailyTitle = () => slot('map').current === slot('map').options[0].id ? 'World Map' : `World Map (${mapName})`;
const dailyElapsed = () => daily ? performance.now() - dailyStartedAt : 0;

function saveDaily() {
  if (!daily || !scoped) return;
  daily.elapsed = dailyElapsed();
  scoped.set('daily', daily);
}
addEventListener('pagehide', saveDaily);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveDaily();
  else if (daily) dailyStartedAt = performance.now() - daily.elapsed;
});

/** Today's countries on this map, the same for everyone: seeded by the day and the map, never by history. */
function startDaily() {
  if (!geometry) return;
  const map = slot('map').current;
  const { number, key } = today();
  const played = playedDaily(history().filter(entry => entry.data?.daily?.map === map), number);
  if (played) { showDailyResult(played); return; }
  /** @type {Daily | undefined} */
  const saved = scoped?.get('daily');
  if (saved && saved.number === number && saved.map === map && Array.isArray(saved.exercises)) daily = saved;
  else {
    const random = seeded(`world-map/${map}/${key}`);
    const exercises = dailyRound(countries, random);
    const starts = exercises.map(() => /** @type {[number, number]} */ ([random() * 360 - 180, random() * 70 - 35]));
    daily = { number, map, exercises, starts, index: 0, cells: '', firstTries: 0, elapsed: 0 };
  }
  dailyStartedAt = performance.now() - daily.elapsed;
  dailyButton.hidden = true;
  lastCountry = undefined;
  selectNext();
}
dailyButton.addEventListener('click', startDaily);

function finishDaily() {
  if (!daily) return;
  /** @type {DailyResult} */
  const result = { number: daily.number, score: daily.firstTries, max: daily.exercises.length,
    seconds: Math.round(dailyElapsed() / 100) / 10, cells: daily.cells, map: daily.map };
  learn({ data: { daily: result } });
  scoped?.set('daily', undefined);
  daily = undefined;
  showDailyResult(result);
}

/** @param {DailyResult} result */
function showDailyResult(result) {
  daily = undefined;
  question = exercise = undefined;
  stopFlight();
  fills();
  dailyButton.hidden = true;
  prompt.textContent = `Today's challenge #${result.number}: ${result.score} of ${result.max} found at first try, in ${formatSeconds(result.seconds)}. ${result.cells}`;
  answers.replaceChildren(shareButton(shareText({ title: dailyTitle(), ...result, slots: { map: result.map ?? slot('map').current } })));
  button('Back to practice', () => {
    dailyButton.hidden = false;
    selectNext();
  });
}
