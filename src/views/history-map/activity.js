// History Map: step through a story on the globe, then practise it. This file
// holds the view's state (the story, the time, explore or practice) and the
// explore panel, and wires the parts together: the globe (map.mjs), the
// timeline (timeline.mjs), the practice round (exercises.mjs) and today's
// challenge (daily.mjs).

import { datasetPicker, datasetSession, datasetSetup, history, learn, loadProblem, query, settingsPanel, slot, state } from 'theadoc';
import { dailyRequested } from 'theadoc/daily';
import { createDaily } from './daily.mjs';
import { reducedMotion } from './elements.mjs';
import { createExercises, RECALLED } from './exercises.mjs';
import { prepare } from './geometry.mjs';
import { createMap } from './map.mjs';
import { buildRound, MIN_SEEN, replay } from './practice.mjs';
import { formatYear } from './story.mjs';
import { createTimeline } from './timeline.mjs';

/**
 * @typedef {import('./story.mjs').Lesson} Lesson
 * @typedef {import('./story.mjs').Story} Story
 * @typedef {import('./map.mjs').Camera} Camera
 * @typedef {import('./map.mjs').Capital} Capital
 */

/** @template {HTMLElement} T @param {string} id @returns {T} */
const node = id => /** @type {T} */ (document.getElementById(id));
const appElement = node('app');
const mapElement = node('map');
const ui = {
  explore: node('explore'), practice: node('practice'), toggle: /** @type {HTMLButtonElement} */ (node('practice-toggle')),
  layerList: settingsPanel().find('#layer-list'), stopYear: node('stop-year'), stopCount: node('stop-count'), stopCore: node('stop-core'),
  stopText: node('stop-text'), stopMore: node('stop-more'), debate: node('stop-debate'), debateQuestion: node('debate-question'), debatePositions: node('debate-positions'), deeper: /** @type {HTMLDetailsElement} */ (node('stop-deeper')),
  sourceList: node('source-list'), toolbar: node('toolbar'),
  draftNote: settingsPanel().find('#draft-note'), panel: node('panel'), prev: /** @type {HTMLButtonElement} */ (node('prev')), next: /** @type {HTMLButtonElement} */ (node('next')),
  back: /** @type {HTMLButtonElement} */ (node('back-to-stop')), timeline: node('timeline'),
  time: /** @type {HTMLInputElement} */ (node('time')),
  daily: /** @type {HTMLButtonElement} */ (node('daily')),
};

const lessons = slot('lesson');
settingsPanel().find('#picker').append(datasetPicker(lessons, { selectable: false }));

/** @type {Story | undefined} */
let story;
/** @type {Capital[]} */
let capitals = [];
/** How much the learner recently practised each place elsewhere, by Wikidata ID. @type {Map<string, number>} */
let recentPlaces = new Map();
let time = 1200;
/** @type {'explore' | 'practice'} */
let mode = 'explore';
let stopIndex = 0;
let free = false;
/** Modern reference places are opt-in, so the history reads first. @type {Set<string>} */
const hiddenLayers = new Set(/** @type {string[]} */ (state.get('hidden-layers') ?? ['reference']));
/** @type {import('theadoc').ScopedState | undefined} */
let lessonState;
/** Start the daily once a story is loaded: asked for by link or from setup. */
let wantDaily = dailyRequested();

const progress = () => replay(history(), story?.id ?? '');

const map = createMap({
  map: mapElement, canvas: /** @type {HTMLCanvasElement} */ (node('base')),
  overlay: /** @type {SVGSVGElement} */ (/** @type {unknown} */ (node('overlay'))), callouts: node('callouts'),
  toolbar: ui.toolbar, panel: ui.panel, toggle: ui.toggle,
}, {
  story: () => story, time: () => time, hidden: () => hiddenLayers,
  capitals: () => mode === 'explore' ? capitals : [], recent: () => recentPlaces,
  filter: event => exercises.allowsGesture(event),
});
const { camera } = map;
node('zoom-in').addEventListener('click', () => camera.zoomBy(1.6));
node('zoom-out').addEventListener('click', () => camera.zoomBy(1 / 1.6));

const timeline = createTimeline({
  pins: node('pins'), stems: /** @type {SVGSVGElement} */ (/** @type {unknown} */ (node('stems'))), time: ui.time, year: node('year'),
}, {
  lesson: () => story?.lesson, seen: () => progress().seen,
  current: () => mode === 'explore' && !free ? stopIndex : -1,
  enabled: () => mode === 'explore', choose: index => showStop(index),
});

/** Flies the camera, and time along with it, to a target. @param {Camera} to @param {number} [toTime] */
function flyTo(to, toTime = time) {
  const fromTime = time;
  camera.flyTo(to, {
    frame(t) {
      time = t >= 1 ? toTime : fromTime + (toTime - fromTime) * t;
      timeline.sync(time);
    },
  });
}

const exercises = createExercises({
  map: mapElement, prompt: node('prompt'), exercise: node('exercise'), roundStep: node('round-step'), roundDots: node('round-dots'),
  confirm: /** @type {HTMLButtonElement} */ (node('confirm')), redraw: /** @type {HTMLButtonElement} */ (node('redraw')),
  continue: /** @type {HTMLButtonElement} */ (node('continue')),
}, {
  map, story: () => story, flyTo, setTime: at => { time = at; },
  finish(results, round) {
    if (daily.active) { daily.finish(results, round); return; }
    const right = results.filter(score => score >= RECALLED).length;
    const more = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Practice more' });
    more.addEventListener('click', startPractice);
    const back = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Back to explore' });
    back.addEventListener('click', setExplore);
    exercises.conclude(`Round done: ${right} of ${round.length} right.`, [more, back]);
    more.focus();
  },
});

const daily = createDaily({ button: ui.daily, problem: ui.stopText }, {
  lessons, story: () => story, useStory: useLesson, exercises, enterPractice, back: setExplore,
});

/** Starts today's challenge, unless one is running. */
function startDaily() {
  wantDaily = false;
  return daily.start();
}
ui.daily.addEventListener('click', () => void startDaily());

ui.time.addEventListener('input', () => {
  if (mode !== 'explore') return;
  camera.stop();
  time = Number(ui.time.value);
  if (!free) {
    free = true;
    ui.back.hidden = false;
    ui.back.textContent = `Return to event ${stopIndex + 1}`;
    ui.timeline.dataset.free = 'true';
    map.setScene({ visible: null, labelled: null, emphasis: null, callout: null });
    timeline.update();
  }
  timeline.sync(time);
  map.draw();
});

// --- Explore ----------------------------------------------------------------

function renderLayers() {
  if (!story) return;
  const entries = [...Object.entries(story.lesson.layers), ['reference', 'Modern capitals']];
  ui.layerList.replaceChildren(...entries.map(([key, label]) => {
    const row = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !hiddenLayers.has(key);
    box.addEventListener('change', () => {
      if (box.checked) hiddenLayers.delete(key); else hiddenLayers.add(key);
      state.set('hidden-layers', [...hiddenLayers]);
      map.draw();
    });
    row.append(box, ` ${label}`);
    return row;
  }));
}

/** @param {number} index @param {boolean} [animate] */
function showStop(index, animate = true) {
  if (!story) return;
  const { lesson } = story;
  const stop = lesson.stops[index];
  stopIndex = index;
  free = false;
  if (document.activeElement === ui.back) ui.time.focus();
  ui.back.hidden = true;
  delete ui.timeline.dataset.free;
  lessonState?.set('stop', index);
  ui.stopYear.textContent = formatYear(stop.time);
  ui.stopCount.textContent = `${index + 1} / ${lesson.stops.length}`;
  ui.stopCore.textContent = stop.core;
  ui.stopText.textContent = stop.text;
  ui.stopMore.textContent = stop.more ?? '';
  ui.deeper.open = false;
  const debate = stop.debate;
  ui.debate.hidden = !debate;
  ui.debateQuestion.textContent = debate?.question ?? '';
  ui.debatePositions.replaceChildren(...(debate?.positions ?? []).map(position => {
    const item = document.createElement('li');
    const cite = document.createElement('cite');
    position.sources.forEach((key, i) => {
      const source = lesson.sources[key];
      cite.append(i ? '; ' : '(', Object.assign(document.createElement('a'), { href: source.primaryUrl, textContent: source.short, title: source.name, target: '_blank', rel: 'noopener' }));
    });
    cite.append(')');
    item.append(position.view, ' ', cite);
    return item;
  }));
  ui.sourceList.replaceChildren(...stop.sources.map(key => {
    const source = lesson.sources[key];
    const item = document.createElement('li');
    const link = Object.assign(document.createElement('a'), { href: source.primaryUrl, textContent: source.name, target: '_blank', rel: 'noopener' });
    item.append(link);
    for (const [label, url] of Object.entries(source.urls ?? {})) {
      item.append(' · ', Object.assign(document.createElement('a'), { href: url, textContent: label, target: '_blank', rel: 'noopener' }));
    }
    return item;
  }));
  const atStart = index === 0;
  const atEnd = index === lesson.stops.length - 1;
  const focused = document.activeElement;
  ui.prev.disabled = atStart;
  ui.next.disabled = atEnd;
  if (atEnd && focused === ui.next && !atStart) ui.prev.focus();
  if (atStart && focused === ui.prev && !atEnd) ui.next.focus();
  ui.prev.setAttribute('aria-label', index ? `Previous event: ${lesson.stops[index - 1].title}` : 'Previous event');
  ui.next.setAttribute('aria-label', index < lesson.stops.length - 1 ? `Next event: ${lesson.stops[index + 1].title}` : 'Next event');
  const focus = new Set(stop.focus);
  map.setScene({ visible: null, labelled: focus, emphasis: focus, callout: { key: `stop:${stop.id}`, stop, entity: stop.focus[0] } });
  const view = map.stopView(stop);
  if (animate) flyTo(view, stop.time);
  else { camera.jumpTo(view); time = stop.time; timeline.sync(time); map.draw(); }
  learn({ data: { lesson: story.id, stops: [stop.id] } });
  timeline.update();
  updateToggle();
}

ui.prev.addEventListener('click', () => showStop(Math.max(0, stopIndex - 1)));
ui.next.addEventListener('click', () => showStop(Math.min((story?.lesson.stops.length ?? 1) - 1, stopIndex + 1)));
ui.back.addEventListener('click', () => showStop(stopIndex));
addEventListener('keydown', event => {
  if (mode !== 'explore' || document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (![document.body, appElement, ui.prev, ui.next].includes(/** @type {HTMLElement} */ (event.target))) return;
  if (event.key === 'ArrowRight') ui.next.click();
  if (event.key === 'ArrowLeft') ui.prev.click();
});

/** Shows the practice button once enough events are seen; its first appearance draws the eye, once per story. */
function updateToggle() {
  if (!story) return;
  const known = new Set(story.lesson.stops.map(stop => stop.id));
  const seen = [...progress().seen.keys()].filter(id => known.has(id)).length;
  const show = mode === 'practice' || seen >= MIN_SEEN;
  const appearing = show && ui.toggle.hidden;
  ui.toggle.hidden = !show;
  ui.toggle.textContent = mode === 'practice' ? 'Exit practice' : 'Practice what you learned';
  ui.toggle.classList.toggle('exit', mode === 'practice');
  if (appearing && !lessonState?.get('practice-hinted')) {
    lessonState?.set('practice-hinted', true);
    if (!reducedMotion()) {
      ui.toggle.animate([
        { opacity: 0, transform: 'translateY(12px) scale(.8)' },
        { opacity: 1, transform: 'translateY(0) scale(1.08)', offset: 0.35 },
        { transform: 'scale(1)', offset: 0.5 },
        { transform: 'scale(1)', boxShadow: '0 0 0 0 #9a4a1f88', offset: 0.6 },
        { transform: 'scale(1)', boxShadow: '0 0 0 14px #9a4a1f00' },
      ], { duration: 1600, easing: 'ease-out' });
    }
  }
}

ui.toggle.addEventListener('click', () => {
  if (mode === 'practice') setExplore();
  else startPractice();
});

// --- Practice ---------------------------------------------------------------

function setExplore() {
  exercises.cancel();
  // Back from a daily to the story the learner had chosen before it.
  const home = daily.end();
  if (home) useLesson(home.id, home.lesson);
  ui.daily.hidden = false;
  mode = 'explore';
  appElement.classList.remove('practising');
  ui.explore.hidden = false;
  ui.practice.hidden = true;
  if (story) {
    showStop(stopIndex);
    ui.toggle.focus();
    requestAnimationFrame(timeline.render);
  }
}

/** Switches the panel to practice; today's challenge is not on offer there. */
function enterPractice() {
  mode = 'practice';
  timeline.close();
  free = false;
  appElement.classList.add('practising');
  ui.explore.hidden = true;
  ui.practice.hidden = false;
  ui.daily.hidden = true;
  updateToggle();
}

function startPractice() {
  if (!story) return;
  const since = Number(lessonState?.get('practice-started') ?? 0);
  lessonState?.set('practice-started', Date.now());
  const round = buildRound({ story: story.id, stops: story.lesson.stops, entities: story.lesson.entities, progress: progress(), since });
  enterPractice();
  // A practice round keeps today's challenge on offer.
  ui.daily.hidden = false;
  exercises.start(round);
}

// --- Loading ----------------------------------------------------------------

/** Makes a story the one the map draws and the exercises ask about. @param {string} id @param {Lesson} lesson */
function useLesson(id, lesson) {
  story = { id, lesson, prepared: prepare(lesson.entities) };
  ui.draftNote.hidden = lesson.reviewed;
  ui.time.min = String(lesson.domain[0]);
  ui.time.max = String(lesson.domain[1]);
  if (lessonState) renderLayers();
}

// The base map and reference layer are context: without them, a copied view
// still shows the story on a plain globe.
const begin = () => datasetSession({
  slots: { lesson: 'required', base: 'optional', reference: 'optional' },
  async load({ lesson: lessonPack, base, reference }) {
    const [data, points, practiced] = await Promise.all([/** @type {import('theadoc').Pack} */ (lessonPack).json('lesson.json'),
      reference?.json('points.json').catch(error => { console.warn(error); }), query({ ns: 'wikidata', limit: 500 }), map.baseMap.use(base)]);
    return { id: lessons.current, lesson: /** @type {Lesson} */ (data), points, practiced };
  },
  start(data, scoped) {
    daily.end();
    ui.daily.hidden = false;
    useLesson(data.id, data.lesson);
    lessonState = scoped;
    capitals = data.points ?? [];
    recentPlaces = new Map(data.practiced.map(({ ref, effort }) => [ref.slice('wikidata:'.length), effort]));
    renderLayers();
    const saved = Number(scoped.get('stop'));
    stopIndex = Number.isInteger(saved) && saved >= 0 && saved < data.lesson.stops.length ? saved : 0;
    ui.toggle.hidden = true;
    mode = 'explore';
    exercises.cancel();
    appElement.classList.remove('practising');
    ui.explore.hidden = false;
    ui.practice.hidden = true;
    timeline.render();
    showStop(stopIndex, false);
    if (wantDaily) void startDaily();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      ui.stopCore.textContent = '';
      ui.stopText.textContent = 'Loading…';
    } else if (status.state === 'error') {
      ui.stopText.replaceChildren(loadProblem(status, 'Could not load the story.'));
    }
  },
});

void datasetSetup('lesson', mode => {
  if (mode === 'daily') wantDaily = true;
  begin();
}, {
  again(mode) {
    if (mode !== 'daily') return;
    wantDaily = true;
    // The same story again: nothing reloads, so start the daily here.
    if (story && lessons.current === story.id) void startDaily();
  },
});
