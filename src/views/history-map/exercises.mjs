// A round of exercises in the practice panel: put three events in order, say
// what happened, find the year block by block, and tap, sketch or trace a
// place on the map. Each answer is recorded as a learning event; the view
// decides what follows the round.

import { learn } from 'theadoc';
import { distanceKm } from 'theadoc/globe';
import { captureStroke, regionScore, regionScoreText } from 'theadoc/sketch';
import { fadeIn, fadeOut, iconOf, reducedMotion } from './elements.mjs';
import { liveShape, resolvePath, routeScore, shapeAt, simplify, smooth, toleranceScore } from './geometry.mjs';
import { whatOptions } from './practice.mjs';
import { createOrdering } from './sortable.mjs';
import { correctBlock, stagedScore, stagesFor } from './staged-year.mjs';
import { formatYear, stopById } from './story.mjs';

/**
 * @typedef {import('./practice.mjs').Exercise} Exercise
 * @typedef {import('./practice.mjs').Kind} Kind
 * @typedef {import('./practice.mjs').PlaceMode} PlaceMode
 * @typedef {import('./story.mjs').Stop} Stop
 * @typedef {import('./story.mjs').Story} Story
 * @typedef {import('./map.mjs').Scene} Scene
 * @typedef {import('./map.mjs').Sketch} Sketch
 * @typedef {import('theadoc/globe').GlobeView} Camera
 * @typedef {{ daily?: number, before?: (exercise: Exercise) => void }} RoundOptions
 *   `daily` is the number of today's challenge the round plays; `before` runs
 *   ahead of each exercise, so a daily can switch to the exercise's story.
 */

/** How much of an answer (0 to 1) must be right to count as recalled. */
export const RECALLED = 0.5;

/**
 * @param {{ map: HTMLElement, prompt: HTMLElement, exercise: HTMLElement, roundStep: HTMLElement, roundDots: HTMLElement,
 *   confirm: HTMLButtonElement, redraw: HTMLButtonElement, continue: HTMLButtonElement }} ui
 * @param {{
 *   map: ReturnType<typeof import('./map.mjs').createMap>, story: () => Story | undefined,
 *   flyTo: (view: Camera, time: number) => void, setTime: (time: number) => void,
 *   finish: (results: number[], round: Exercise[]) => void,
 * }} inputs `flyTo` moves the camera and time together; `finish` runs after
 *   the last exercise with each one's score from 0 to 1.
 */
export function createExercises(ui, { map, story, flyTo, setTime, finish }) {
  const mapElement = ui.map;
  /** @type {Exercise[]} */
  let round = [];
  let step = 0;
  /** @type {number[]} */
  let results = [];
  /** @type {RoundOptions} */
  let options = {};
  /** The running exercise: what is answered, and how to check it. */
  let run = /** @type {{ answered: boolean, place?: { stop: Stop, mode: PlaceMode, target: string }, sketch?: Sketch, check?: () => void } | undefined} */ (undefined);

  const sketching = () => Boolean(run && !run.answered && run.place && run.place.mode !== 'point');
  const placing = () => Boolean(run && !run.answered && run.place);

  /** @param {{ confirm?: string | false, redraw?: boolean, next?: string | false }} buttons */
  function setActions({ confirm = false, redraw = false, next = false }) {
    ui.confirm.hidden = !confirm;
    ui.confirm.disabled = true;
    if (confirm) ui.confirm.textContent = confirm;
    ui.redraw.hidden = !redraw;
    ui.continue.hidden = !next;
    if (next) ui.continue.textContent = next;
  }

  /** @param {string} text @param {Stop} [stop] */
  function setPrompt(text, stop) {
    const lesson = story()?.lesson;
    const icon = stop && lesson && iconOf(lesson, stop);
    ui.prompt.replaceChildren(...(icon ? [icon] : []), Object.assign(document.createElement('span'), { textContent: text }));
  }

  function renderDots() {
    const { daily } = options;
    ui.roundStep.textContent = (daily ? `Today's challenge #${daily} · ` : '')
      + (step < round.length ? `Exercise ${step + 1} of ${round.length}` : 'Round done')
      + (daily && step < round.length ? ` · ${story()?.lesson.title ?? ''}` : '');
    ui.roundDots.replaceChildren(...round.map((_, i) => {
      const dot = document.createElement('li');
      if (i === step) dot.className = 'current';
      else if (results[i] !== undefined) dot.className = results[i] >= RECALLED ? 'right' : 'wrong';
      return dot;
    }));
  }

  function runStep() {
    if (step < round.length) options.before?.(round[step]);
    const current = story();
    if (!current) return;
    stroke.cancel();
    run = { answered: false };
    mapElement.classList.remove('sketching');
    ui.exercise.replaceChildren();
    setActions({});
    renderDots();
    if (step >= round.length) {
      run = undefined;
      finish(results, round);
      return;
    }
    const exercise = round[step];
    const stop = (/** @type {string} */ id) => stopById(current.lesson, id);
    if (exercise.kind === 'order') askOrder(exercise.stops.map(stop));
    else if (exercise.kind === 'what') askWhat(stop(exercise.stop));
    else if (exercise.kind === 'year') askYear(current, stop(exercise.stop));
    else if (exercise.kind === 'place') askPlace(current, stop(exercise.stop), exercise.mode);
    ui.prompt.focus();
  }

  /**
   * Records an answer: one attempt per stop, scored good when at least
   * RECALLED of it was right and again otherwise; the round's mark; and the feedback.
   * @param {Kind} kind @param {{ stop: Stop, score: number }[]} scores 0 to 1 per stop @param {string} feedback
   */
  function answer(kind, scores, feedback) {
    if (!run) return;
    run.answered = true;
    mapElement.classList.remove('sketching');
    const { daily } = options;
    for (const { stop, score } of scores) {
      learn({ score: score >= RECALLED ? 1 : -2,
        data: { lesson: story()?.id, stops: [stop.id], exercise: kind, ...(daily ? { daily } : {}) } });
    }
    results[step] = scores.reduce((sum, { score }) => sum + score, 0) / scores.length;
    ui.prompt.replaceChildren(Object.assign(document.createElement('span'), { textContent: feedback }));
    setActions({ next: step === round.length - 1 ? 'Finish' : 'Next' });
    renderDots();
    ui.continue.focus();
  }

  ui.continue.addEventListener('click', () => { step++; runStep(); });
  ui.confirm.addEventListener('click', () => run?.check?.());
  ui.redraw.addEventListener('click', () => {
    if (!run?.sketch) return;
    run.sketch.points = [];
    ui.confirm.disabled = true;
    ui.redraw.hidden = true;
    map.setScene({ ...map.scene, sketch: undefined });
    ui.prompt.focus();
  });

  /** The map at a stop's moment, with its events emphasised. @param {Stop} stop @param {Partial<Scene>} [changes] @returns {Scene} */
  function stopScene(stop, changes = {}) {
    const focus = new Set(stop.focus);
    return { visible: null, labelled: focus, emphasis: focus, callout: null, ...changes };
  }

  /** @param {Stop} stop */
  const revealed = stop => ({ key: `exercise:${step}:${stop.id}`, stop, entity: stop.focus[0] });

  /** 1. Order three events in time, by dragging them into slots. @param {Stop[]} stops */
  function askOrder(stops) {
    const lesson = /** @type {Story} */ (story()).lesson;
    setPrompt('Put these events in order, earliest first.');
    map.setScene({ visible: [], labelled: new Set(), emphasis: null, callout: null });
    const root = document.createElement('div');
    root.className = 'ordering';
    const pool = document.createElement('div');
    pool.className = 'pool';
    pool.setAttribute('aria-label', 'Events to place');
    const row = document.createElement('div');
    row.className = 'slots';
    const slots = ['Earliest', 'Middle', 'Latest'].map(label => {
      const element = document.createElement('div');
      element.className = 'slot';
      element.dataset.label = label;
      element.setAttribute('aria-label', label);
      return element;
    });
    row.append(...slots);
    const live = document.createElement('p');
    live.className = 'visually-hidden';
    live.setAttribute('aria-live', 'polite');
    live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
    root.append(pool, row, live);
    ui.exercise.append(root);
    /** @type {Map<string, HTMLElement>} */
    const cards = new Map(stops.map(stop => {
      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.id = stop.id;
      card.dataset.label = stop.core;
      const icon = iconOf(lesson, stop);
      const text = Object.assign(document.createElement('span'), { textContent: stop.core });
      const when = Object.assign(document.createElement('span'), { className: 'when', textContent: formatYear(stop.time) });
      card.append(icon ?? document.createElement('span'), text, when);
      card.setAttribute('aria-label', stop.core);
      return [stop.id, card];
    }));
    const ordering = createOrdering({
      pool, slots, cards,
      onChange: arrangement => { ui.confirm.disabled = arrangement.slots.includes(null); },
      announce: message => { live.textContent = message; },
    });
    setActions({ confirm: 'Check order' });
    if (run) run.check = () => {
      const placed = /** @type {string[]} */ (ordering.arrangement.slots);
      const correct = [...stops].sort((a, b) => a.time - b.time).map(stop => stop.id);
      ordering.lock();
      placed.forEach((id, i) => {
        const card = cards.get(id);
        if (!card) return;
        const right = id === correct[i];
        card.classList.add(right ? 'correct' : 'wrong');
        card.append(Object.assign(document.createElement('span'), { className: 'ordering-result', textContent: right ? 'Originally correct' : 'Originally misplaced' }));
      });
      root.classList.add('revealed');
      const right = placed.filter((id, i) => id === correct[i]).length;
      answer('order', stops.map(stop => ({ stop, score: placed.indexOf(stop.id) === correct.indexOf(stop.id) ? 1 : 0 })),
        right === 3 ? 'All three in the right order.' : `${right} of 3 in the right place. Here is the right order.`);
      setTimeout(() => ordering.show(correct), reducedMotion() ? 0 : 650);
    };
  }

  /** 2. What happened here in a year? @param {Stop} stop */
  function askWhat(stop) {
    setPrompt(`What happened here in ${formatYear(stop.time)}?`);
    map.setScene(stopScene(stop, { labelled: new Set() }));
    flyTo(map.stopView(stop), stop.time);
    const answers = document.createElement('div');
    answers.className = 'answers';
    answers.append(...whatOptions(stop).map(option => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: option });
      button.addEventListener('click', () => {
        if (run?.answered) return;
        const right = option === stop.core;
        for (const other of /** @type {NodeListOf<HTMLButtonElement>} */ (answers.querySelectorAll('button'))) {
          other.disabled = true;
          if (other.textContent === stop.core) {
            other.classList.add('correct');
            other.prepend('Correct: ');
          } else if (other === button) {
            other.classList.add('wrong');
            other.prepend('Your answer: ');
          }
        }
        map.setScene(stopScene(stop, { callout: revealed(stop) }));
        answer('what', [{ stop, score: right ? 1 : 0 }], right ? 'Yes.' : `Not quite. In ${formatYear(stop.time)}: ${stop.core}.`);
      });
      return button;
    }));
    ui.exercise.append(answers);
  }

  /** 3. When did it happen? Narrowed down block by block. @param {Story} current @param {Stop} stop */
  function askYear(current, stop) {
    setPrompt(`When? ${stop.core}`, stop);
    // Labels can name years ("Kurultai of 1206"), so they wait for the answer.
    map.setScene(stopScene(stop, { labelled: new Set() }));
    flyTo(map.stopView(stop), stop.time);
    const stages = stagesFor(current.lesson.domain, stop.time, stop.precision);
    /** @type {number[]} */
    const wrong = stages.map(() => 0);
    const unitName = { 1000: 'Which millennium?', 100: 'Which century?', 10: 'Which decade?', 1: 'Which year?' };
    const done = () => {
      const score = stagedScore(stages, wrong);
      const last = stages.at(-1);
      const when = stop.precision === 'year' || !last ? formatYear(stop.time) : `the ${last.blocks[correctBlock(last, stop.time)].label}`;
      map.setScene(stopScene(stop, { callout: revealed(stop) }));
      answer('year', [{ stop, score }], `${score >= RECALLED ? 'Yes' : 'Got there'}: ${when}.${wrong.some(Boolean) ? ` ${wrong.reduce((a, b) => a + b, 0)} wrong guesses on the way.` : ''}`);
    };
    const activeRun = run;
    /** @param {number} index */
    const showStage = index => {
      if (run !== activeRun) return;
      if (index >= stages.length) { done(); return; }
      const stage = stages[index];
      const right = correctBlock(stage, stop.time);
      const element = document.createElement('div');
      element.className = 'stage';
      const label = Object.assign(document.createElement('p'), { className: 'stage-label', textContent: unitName[/** @type {1000 | 100 | 10 | 1} */ (stage.unit)] });
      label.style.margin = '0';
      const blocks = document.createElement('div');
      blocks.className = 'blocks';
      blocks.append(...stage.blocks.map((block, i) => {
        const button = Object.assign(document.createElement('button'), { type: 'button', textContent: block.label });
        button.addEventListener('click', () => {
          if (i !== right) {
            wrong[index]++;
            button.disabled = true;
            button.classList.add('out');
            // Three misses are enough: leave only the right block to pick.
            if (wrong[index] >= 3) {
              const buttons = /** @type {HTMLButtonElement[]} */ ([...blocks.querySelectorAll('button')]);
              for (const other of buttons) if (other !== buttons[right]) { other.disabled = true; other.classList.add('out'); }
              buttons[right].focus();
              return;
            }
            const enabled = [...blocks.querySelectorAll('button:not(:disabled)')];
            const next = enabled.find(other => button.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
            /** @type {HTMLButtonElement | undefined} */ (next ?? enabled.at(-1))?.focus();
            return;
          }
          button.classList.add('hit');
          button.append(' ✓');
          label.tabIndex = -1;
          label.focus();
          for (const other of /** @type {NodeListOf<HTMLButtonElement>} */ (blocks.querySelectorAll('button'))) other.disabled = true;
          setTimeout(() => {
            fadeOut(element, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-6px)' }], 140);
            setTimeout(() => showStage(index + 1), reducedMotion() ? 0 : 150);
          }, reducedMotion() ? 0 : 380);
        });
        return button;
      }));
      element.append(label, blocks);
      ui.exercise.append(element);
      fadeIn(element, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }]);
      if (index > 0) {
        label.tabIndex = -1;
        label.focus();
      }
    };
    showStage(0);
  }

  /** 4. Where? Tap a place, or sketch a region or a route. @param {Story} current @param {Stop} stop @param {PlaceMode} placeMode */
  function askPlace(current, stop, placeMode) {
    if (!run) return;
    const target = /** @type {string} */ (stop.ask.place?.target);
    const entity = current.lesson.entities[target];
    run.place = { stop, mode: placeMode, target };
    setTime(stop.time);
    map.setScene({ visible: [], labelled: new Set(), emphasis: null, callout: null });
    // Frame the area loosely and off centre, so the view does not give it away.
    const bearing = Math.random() * 2 * Math.PI;
    /** @type {Camera} */
    let view;
    if (placeMode === 'point') {
      const [lon, lat] = /** @type {[number, number]} */ (entity.at);
      const offset = Math.random() * 12;
      view = map.viewAround([lon + Math.cos(bearing) * offset, lat + Math.sin(bearing) * offset * 0.6], 0.42);
      setPrompt(`Tap where this was: ${entity.label} (${formatYear(stop.time)}).`, stop);
    } else {
      const fit = map.cameraFor(map.outline([target], stop.time), 2.2);
      const offset = Math.random() * 18 / Math.sqrt(fit.k);
      view = { ...fit, lon: fit.lon + Math.cos(bearing) * offset, lat: Math.max(-70, Math.min(70, fit.lat + Math.sin(bearing) * offset * 0.6)) };
      run.sketch = { mode: placeMode, points: [], closed: placeMode === 'region' };
      mapElement.classList.add('sketching');
      setPrompt(placeMode === 'region'
        ? `Sketch the ${entity.label} around ${formatYear(stop.time)}: draw its outline in one stroke.`
        : `Draw the ${entity.label} (${formatYear(stop.time)}) in one stroke.`, stop);
      setActions({ confirm: 'Check sketch' });
      run.check = () => checkSketch(stop, target);
    }
    flyTo(view, stop.time);
  }

  /** @param {Stop} stop @param {string} target */
  function checkSketch(stop, target) {
    const current = story();
    if (!current || !run?.sketch) return;
    const entity = current.lesson.entities[target];
    const drawn = simplify(run.sketch.points);
    const after = stopScene(stop, { visible: [target], labelled: new Set([target]), emphasis: new Set([target]), callout: revealed(stop), sketch: run.sketch });
    if (run.sketch.mode === 'region') {
      const rings = liveShape(shapeAt(/** @type {any} */ (current.prepared.get(target)?.frames), stop.time)).flat();
      const result = regionScore(drawn, rings);
      map.setScene(after);
      answer('place', [{ stop, score: result.score }],
        `${result.score >= RECALLED ? 'Good' : 'Not quite'}. ${regionScoreText(result)}`);
    } else {
      const line = smooth(resolvePath(/** @type {any[]} */ (entity.path), current.lesson.entities), false);
      const result = routeScore(drawn, line, entity.directed);
      map.setScene(after);
      answer('place', [{ stop, score: result.score }],
        `${result.score >= RECALLED ? 'Good' : 'Not quite'}: at its farthest, your line is about ${Math.round(result.offsetKm)} km from the route.`);
    }
  }

  const stroke = captureStroke(mapElement, {
    current: () => sketching() ? run?.sketch : undefined,
    coordinate: event => map.camera.lonLatAt(event.clientX, event.clientY),
    update(sketch, complete) {
      ui.confirm.disabled = !complete;
      ui.redraw.hidden = !complete;
      if (map.scene.sketch !== sketch) map.setScene({ ...map.scene, sketch });
      else map.draw();
    },
  });

  mapElement.addEventListener('click', event => {
    const current = story();
    if (!current || !run || run.answered || run.place?.mode !== 'point') return;
    const at = map.camera.lonLatAt(event.clientX, event.clientY);
    if (!at) return;
    const { stop, target } = run.place;
    const entity = current.lesson.entities[target];
    const tolerance = Math.max(150, /** @type {number} */ (entity.radius) * 3);
    const km = distanceKm(at, /** @type {[number, number]} */ (entity.at));
    const score = toleranceScore(km, tolerance);
    map.setScene(stopScene(stop, { visible: [target], labelled: new Set([target]), emphasis: new Set([target]), callout: revealed(stop), guess: at }));
    answer('place', [{ stop, score }], `${score >= RECALLED ? 'Close enough' : 'Not quite'}: ${Math.round(km)} km from ${entity.label}.`);
  });

  return {
    /** Starts a round. @param {Exercise[]} exercises @param {RoundOptions} [roundOptions] */
    start(exercises, roundOptions = {}) {
      round = exercises;
      options = roundOptions;
      step = 0;
      results = [];
      runStep();
    },
    /** Stops the running exercise and any stroke being drawn. */
    cancel() {
      stroke.cancel();
      run = undefined;
      mapElement.classList.remove('sketching');
    },
    /**
     * Ends the panel with a message and buttons, after a round or for a daily
     * already played. @param {string} text @param {HTMLElement[]} buttons @param {string} [heading] replaces the round's progress
     */
    conclude(text, buttons, heading) {
      run = undefined;
      if (heading !== undefined) {
        ui.roundStep.textContent = heading;
        ui.roundDots.replaceChildren();
      }
      setActions({});
      setPrompt(text);
      const row = document.createElement('div');
      row.className = 'answers';
      row.append(...buttons);
      ui.exercise.replaceChildren(row);
    },
    /**
     * Which map gestures turn and zoom the globe: while sketching, one finger
     * or the mouse draws and wheel and pinch still zoom; while placing, a
     * double click is two taps. @param {any} event
     */
    allowsGesture(event) {
      if (sketching()) return event.type === 'wheel' || (event.touches?.length ?? 0) > 1;
      return !(placing() && event.type === 'dblclick');
    },
  };
}
