import { datasetSession, learn, loadProblem, slot, topics } from 'theadoc';
import { createEditor } from './editor.mjs';
import { closeDraft, deleteDraft, deleteShape, drafts, emptySketch, outline, segments, takeOtherSide } from './model.mjs';
import { createResult } from './result.mjs';
import { createStage } from './stage.mjs';

/**
 * @typedef {import('./compare.mjs').Country} Country
 * @typedef {import('./model.mjs').Sketch} Sketch
 * What a reload brings back. Once the real map was shown, the sketch is no
 * longer from memory, and finishing it again records nothing.
 * @typedef {{ sketch: Sketch, revealed: boolean }} Saved
 */

/** @template {HTMLElement} T @param {string} id @returns {T} */
const node = id => /** @type {T} */ (document.getElementById(id));
const button = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (node(id));
const element = node('stage');
const ui = {
  map: /** @type {HTMLSelectElement} */ (node('map')), heading: node('heading'), message: node('message'), hint: node('hint'),
  countries: node('countries'), results: node('results'), morph: node('morph'), blend: /** @type {HTMLInputElement} */ (node('blend')),
  drawingActions: node('drawing-actions'), resultActions: node('result-actions'),
  undo: button('undo'), redo: button('redo'), deleteShape: button('delete-shape'), finish: button('finish'),
  closeShape: button('close-shape'), otherSide: button('other-side'), removePoint: button('remove-point'),
  move: button('move'), showAll: button('show-all'),
};

const mapSlot = slot('map');
ui.map.replaceChildren(...mapSlot.options.map(option => new Option(option.title, option.id)));
ui.map.value = mapSlot.current;
ui.map.addEventListener('change', () => mapSlot.select(ui.map.value));
mapSlot.onChange(() => { ui.map.value = mapSlot.current; });

/** @type {'loading' | 'draw' | 'result'} */
let mode = 'loading';
/** @type {Map<string, Country>} */
let countries = new Map();
/** @type {[number, number]} */
let center = [0, 0];
/** @type {import('theadoc').ScopedState | undefined} */
let scoped;
let sketch = emptySketch();
let revealed = false;
/** @type {Sketch[]} */
let past = [];
/** @type {Sketch[]} */
let future = [];
/** @type {string | undefined} */
let selected;
/** The shape picked on the canvas, or the last one drawn. @type {number | undefined} */
let currentShape;
/** What the last stroke could enclose instead, until the next change. @type {import('./model.mjs').Choice | undefined} */
let alternative;
let moving = false;
let spaceHeld = false;
/** @type {import('d3').ZoomTransform | undefined} */
let drawingView;

const country = () => selected === undefined ? undefined : countries.get(selected);
const shapesOf = (/** @type {string} */ code) => sketch.shapes.filter(shape => shape.country === code);
const incomplete = () => {
  const current = country();
  return Boolean(current && shapesOf(current.code).length < current.parts.length);
};

const stage = createStage(element, {
  // One finger or the main button draws while there is something to draw, and pans otherwise.
  filter: event => event.type === 'wheel' || (event.touches?.length ?? 0) > 1 || event.button === 1
    || !event.button && !editor.busy && !editor.drawing(),
  onZoom: () => mode === 'result' ? result.zoomed() : editor.renderPointer(),
});
const editor = createEditor(element, stage, {
  sketch: () => sketch, selected: () => selected, pen: incomplete, moving: () => moving || spaceHeld,
  color: code => countries.get(code)?.color ?? '#202827', name: code => countries.get(code)?.name ?? '',
  change, record,
  drawn({ shape, choice }) {
    currentShape = shape?.id ?? currentShape;
    alternative = choice;
    update();
  },
  pick(code, shape) { select(code); currentShape = shape.id; },
  pointSelected: () => updateContext(),
});
const result = createResult(stage, ui);

function save() {
  scoped?.set('sketch', /** @type {Saved} */ ({ sketch, revealed }));
}

/** Adds an undo step for an edit already made to the sketch. @param {Sketch} before */
function record(before) {
  past.push(before);
  if (past.length > 200) past.shift();
  future = [];
  alternative = undefined;
  save();
  update();
}

/** Runs an edit as one undo step. An edit that returns nothing did nothing. @param {(sketch: Sketch) => unknown} edit */
function change(edit) {
  const before = structuredClone(sketch);
  if (!edit(sketch)) { sketch = before; return false; }
  record(before);
  return true;
}

/** @param {Sketch[]} from @param {Sketch[]} to */
function step(from, to) {
  const next = from.pop();
  if (mode !== 'draw' || !next) return;
  to.push(sketch);
  sketch = next;
  alternative = undefined;
  editor.reset();
  save();
  update();
}

/** @param {string} code */
function select(code) {
  selected = code;
  currentShape = undefined;
  alternative = undefined;
  editor.reset();
  update();
}

function updateContext() {
  const drawing = mode === 'draw';
  const open = drawing && selected !== undefined && drafts(sketch, selected).length > 0;
  ui.closeShape.hidden = !open;
  ui.otherSide.hidden = !drawing || !alternative;
  ui.removePoint.hidden = !drawing || !editor.canRemoveSelected();
}

function updateCountries() {
  for (const item of ui.countries.querySelectorAll('button')) {
    const current = /** @type {Country} */ (countries.get(item.dataset.country ?? ''));
    const done = shapesOf(current.code).length;
    const complete = done >= current.parts.length;
    item.setAttribute('aria-pressed', String(current.code === selected));
    item.classList.toggle('complete', complete);
    item.classList.toggle('started', !complete && (done > 0 || drafts(sketch, current.code).length > 0));
    const progress = /** @type {HTMLElement} */ (item.querySelector('.progress'));
    progress.textContent = complete ? '✓' : current.parts.length > 1 ? `${done}/${current.parts.length}` : '';
    if (complete) progress.setAttribute('aria-label', 'drawn');
    else progress.removeAttribute('aria-label');
  }
}

/** @param {Country} current */
function instruction({ code, parts, limit }) {
  const done = shapesOf(code).length;
  if (limit && !done && !drafts(sketch, code).length) {
    return `${parts.length} shapes: ${parts.map(({ name }) => name).join(', ')}. Only the part ${limit.name} is compared, so you can stop there.`;
  }
  if (drafts(sketch, code).length) return 'Still open. Go on from either end, or close it with a straight line.';
  if (done >= parts.length) return matchMedia('(pointer: coarse)').matches
    ? 'Drawn. Tap a line to see its points. Drag one to move it, or tap the line again to add one.'
    : 'Drawn. Point at any line to adjust it: drag a point, click the line to add one, double-click a point to remove it.';
  if (parts.length > 1) return `${parts.length} shapes: ${parts.map(({ name }) => name).join(', ')}. ${done ? `${parts.length - done} to go.` : 'Draw them in any order.'}`;
  return sketch.shapes.length ? 'Draw the outline. Start and end on a border you already have to share it.' : 'Draw the outline in one stroke.';
}

function update() {
  if (mode !== 'draw') return;
  const current = country();
  ui.heading.textContent = current ? incomplete() ? `Draw ${current.name}` : current.name : sketch.shapes.length ? 'Pick the next country' : 'Pick a country to draw';
  ui.message.textContent = current ? instruction(current) : 'Start with one you know well. The others find their size and place next to it.';
  ui.hint.textContent = sketch.curves.length ? '' : current ? `Draw ${current.name} here` : 'A blank canvas. Pick a country in the list, then draw it here.';
  ui.undo.disabled = !past.length;
  ui.redo.disabled = !future.length;
  ui.deleteShape.disabled = !current || !(shapesOf(current.code).length || drafts(sketch, current.code).length);
  ui.finish.disabled = !sketch.shapes.length;
  updateCountries();
  updateContext();
  editor.render();
}

function listCountries() {
  const all = [...countries.values()].sort((a, b) => a.name.localeCompare(b.name));
  const regions = [...new Set([...countries.values()].map(({ region }) => region))];
  ui.countries.replaceChildren(...regions.map(region => {
    const section = document.createElement('section');
    const heading = document.createElement('h2');
    heading.textContent = region;
    const list = document.createElement('ul');
    list.append(...all.filter(member => member.region === region).map(member => {
      const item = document.createElement('li');
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.dataset.country = member.code;
      choice.style.setProperty('--color', member.color);
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      const progress = document.createElement('span');
      progress.className = 'progress';
      choice.append(swatch, member.name, progress);
      choice.onclick = () => select(member.code);
      item.append(choice);
      return item;
    }));
    section.append(heading, list);
    return section;
  }));
}

/** @param {'draw' | 'result'} next */
function setMode(next) {
  mode = next;
  const drawing = next === 'draw';
  ui.countries.hidden = ui.drawingActions.hidden = ui.move.hidden = !drawing;
  ui.results.hidden = ui.resultActions.hidden = ui.morph.hidden = drawing;
  if (drawing) result.hide();
  else ui.hint.textContent = '';
  editor.setActive(drawing);
  updateContext();
}

/** @param {string | undefined} code */
function compareOne(code) {
  for (const item of ui.results.querySelectorAll('button')) {
    const chosen = item.dataset.country === code;
    item.setAttribute('aria-pressed', String(chosen));
    /** @type {HTMLElement} */ (item.querySelector('.remark')).hidden = !chosen;
  }
  ui.showAll.hidden = code === undefined;
  result.focusOn(code);
}

const percent = (/** @type {number} */ value) => `${Math.round(value * 100)}%`;

function finish() {
  const lines = segments(sketch);
  const drawn = [...countries.values()].filter(({ code }) => shapesOf(code).length)
    .map(member => ({ country: member, rings: shapesOf(member.code).map(({ ring }) => outline(lines, ring)) }));
  if (!drawn.length) return;
  const open = [...new Set(drafts(sketch).map(curve => countries.get(curve.country)?.name))];
  drawingView = stage.transform;
  editor.reset();
  setMode('result');
  const rated = result.show(drawn, [...countries.values()], center);

  if (!revealed) {
    for (const { country: { code, name, wikidata }, result: { score, match } } of rated) {
      learn({ about: [{ ref: `wikidata:${wikidata}`, label: name }, ...topics], score,
        data: { map: mapSlot.current, country: code, shapes: shapesOf(code).length, match: Math.round(match * 100) / 100, drawn: drawn.length } });
    }
    revealed = true;
    save();
  }

  ui.heading.textContent = `${percent(rated.reduce((total, entry) => total + entry.result.match, 0) / rated.length)} match`;
  ui.message.textContent = [
    drawn.length === 1 ? 'With one country, only the shape counts.' : 'Your sketch was moved and scaled as a whole to fit the map.',
    open.length ? `Left out because not closed: ${open.join(', ')}.` : '',
    'Pick a country to compare its shape.',
  ].filter(Boolean).join(' ');
  ui.results.replaceChildren(...rated.map(({ country: member, result: { match }, remark }) => {
    const item = document.createElement('li');
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.dataset.country = member.code;
    choice.style.setProperty('--color', member.color);
    choice.setAttribute('aria-pressed', 'false');
    const parts = [['swatch', ''], ['', member.name], ['match', percent(match)], ['remark', remark]].map(([name, text]) => {
      const span = document.createElement('span');
      span.className = name;
      span.textContent = text;
      return span;
    });
    if (member.limit) parts[1].textContent += `, ${member.limit.name}`;
    parts[3].hidden = true;
    choice.append(...parts);
    choice.onclick = () => compareOne(choice.getAttribute('aria-pressed') === 'true' ? undefined : member.code);
    item.append(choice);
    return item;
  }));
  ui.showAll.hidden = true;
  ui.heading.focus();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) result.play();
}

ui.undo.onclick = () => step(past, future);
ui.redo.onclick = () => step(future, past);
ui.finish.onclick = finish;
ui.removePoint.onclick = () => editor.removeSelected();
ui.closeShape.onclick = () => change(current => {
  const open = selected !== undefined && drafts(current, selected).at(-1);
  return open && closeDraft(current, open);
});
ui.otherSide.onclick = () => {
  const choice = alternative;
  if (!choice) return;
  /** @type {import('./model.mjs').Choice | undefined} */
  let back;
  change(current => {
    back = takeOtherSide(current, choice);
    return true;
  });
  alternative = back;
  updateContext();
};
ui.deleteShape.onclick = () => change(current => {
  if (selected === undefined) return false;
  // An unfinished line goes first, then the shape picked or drawn last.
  const open = drafts(current, selected).at(-1);
  if (open) { deleteDraft(current, open); return true; }
  const own = current.shapes.filter(shape => shape.country === selected);
  const shape = own.find(({ id }) => id === currentShape) ?? own.at(-1);
  if (shape) deleteShape(current, shape);
  return Boolean(shape);
});

button('keep-editing').onclick = () => {
  setMode('draw');
  if (drawingView) stage.show(drawingView, false);
  update();
  ui.heading.focus();
};
button('new-sketch').onclick = () => {
  sketch = emptySketch();
  revealed = false;
  past = [];
  future = [];
  selected = currentShape = alternative = undefined;
  save();
  setMode('draw');
  startView();
  update();
  ui.heading.focus();
};
button('replay').onclick = () => result.play();
ui.blend.addEventListener('input', () => result.scrub(ui.blend.valueAsNumber));
ui.showAll.onclick = () => compareOne(undefined);

/** @param {boolean} on */
function setMoving(on) {
  moving = on;
  ui.move.setAttribute('aria-pressed', String(on));
  editor.renderPointer();
}
ui.move.onclick = () => setMoving(!moving);
button('zoom-in').onclick = () => stage.zoomBy(1.5);
button('zoom-out').onclick = () => stage.zoomBy(1 / 1.5);
button('zoom-fit').onclick = () => mode === 'result' ? result.fit(true) : startView(true);

/** Shows the whole sketch, or an empty canvas at its usual scale. @param {boolean} [animate] */
function startView(animate = false) {
  const points = editor.points();
  const { clientWidth: width, clientHeight: height } = element;
  stage.fit(points.length ? points : [[0, 0], [width, height]], { animate, most: 1 });
}

let hovering = false;
element.addEventListener('pointerenter', () => { hovering = true; });
element.addEventListener('pointerleave', () => { hovering = false; });
/** @param {KeyboardEvent} event */
function onKey(event) {
  if (mode !== 'draw') return;
  const down = event.type === 'keydown';
  if (event.key === ' ' && (hovering || event.target === element || spaceHeld)) {
    // Also when a button has the focus: the pointer is on the canvas.
    event.preventDefault();
    if (spaceHeld !== down) { spaceHeld = down; editor.renderPointer(); }
  }
  if (!down) return;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
    event.preventDefault();
    if (event.key.toLowerCase() === 'y' || event.shiftKey) step(future, past);
    else step(past, future);
  } else if (event.key === 'Delete' || event.key === 'Backspace') editor.removeSelected();
}
addEventListener('keydown', onKey);
addEventListener('keyup', onKey);
addEventListener('blur', () => { spaceHeld = false; });

let sized = false;
new ResizeObserver(() => {
  if (!element.clientWidth || !element.clientHeight) return;
  if (mode === 'result') result.fit();
  else if (!sized && mode === 'draw') startView();
  sized = mode === 'draw';
}).observe(element);

datasetSession({
  slots: { map: 'required' },
  load: ({ map }) => /** @type {Promise<{ center: [number, number], countries: Country[] }>} */ (
    /** @type {import('theadoc').Pack} */ (map).json('countries.json')),
  start(data, state) {
    scoped = state;
    center = data.center;
    countries = new Map(data.countries.map(entry => [entry.code, entry]));
    const saved = /** @type {Saved | undefined} */ (state.get('sketch'));
    sketch = saved?.sketch ?? emptySketch();
    revealed = saved?.revealed ?? false;
    past = [];
    future = [];
    selected = currentShape = alternative = undefined;
    listCountries();
    setMode('draw');
    startView();
    update();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      mode = 'loading';
      ui.heading.textContent = 'Loading map…';
    } else if (status.state === 'error') {
      ui.heading.textContent = 'Could not load the map';
      ui.message.replaceChildren(loadProblem(status, 'Could not load these countries.'));
    }
  },
});
