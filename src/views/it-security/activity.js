import { history, historyReady, learn, locale, localize, state, t, topics } from 'theadoc';
import { Random } from './generators.mjs';
import { graph } from './graph.mjs';
import { beginner, choose, replay, survey, take } from './learner.mjs';
import { parts, raised } from './text.mjs';

/** @typedef {import('theadoc/srs').Score} Score */
/** What is on the screen, in words, for a note to refer to. @typedef {{ node: string, question: string, options?: string[], answer: string, given?: string, expected: number }} Shown */
/** @typedef {Shown & { id: string, at: string, text: string }} Note */

const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
const stage = $('#exercise');
const dialog = /** @type {HTMLDialogElement} */ ($('#notes'));
const noteField = /** @type {HTMLTextAreaElement} */ ($('#note'));
const saveNote = /** @type {HTMLButtonElement} */ ($('#save-note'));
localize();

/** @type {{ score: Score, label: () => string }[]} */
const RATINGS = [
  { score: -2, label: () => t('rate.again') }, { score: -1, label: () => t('rate.hard') },
  { score: 1, label: () => t('rate.good') }, { score: 2, label: () => t('rate.easy') },
];

const random = new Random();
let learner = beginner();
/** @type {Shown | undefined} */
let shown;
/** What the keyboard does now, by key. @type {Record<string, () => void>} */
let keys = {};
/** When the exercise appeared, moved on by the time spent in the notes. */
let since = 0;

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {string} className @param {(Node | string)[]} children
 */
function element(tag, className, ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

/** @param {string} text @param {() => void} onclick @param {string} [className] */
function button(text, onclick, className = '') {
  const node = element('button', className, ...raised(text));
  node.type = 'button';
  node.onclick = onclick;
  return node;
}

/** @param {string} id @param {string} label @param {HTMLButtonElement[]} buttons */
function choices(id, label, buttons) {
  const group = element('div', 'choices', ...buttons);
  group.id = id;
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  return group;
}

/** Records how the exercise went. @param {Score} score @param {Record<string, unknown>} [details] */
function record(score, details = {}) {
  if (!shown) return;
  // The expectation is kept to compare it with what happened.
  const event = learn({ about: topics, score, data: { node: shown.node, expected: Number(shown.expected.toFixed(3)), ms: Math.round(performance.now() - since), ...details } });
  if (event) take(graph, learner, event);
}

function next() {
  const { node, expected } = choose(graph, learner, new Date());
  const moveFocus = stage.contains(document.activeElement);
  if (node.kind === 'card') showCard(node.card, expected);
  else showCalculation(node.generator, expected);
  since = performance.now();
  if (moveFocus) /** @type {HTMLElement} */ (stage.querySelector('.question')).focus({ preventScroll: true });
}

/** @param {HTMLElement[]} content */
function question(...content) {
  const node = element('div', 'question', ...content);
  node.tabIndex = -1;
  return node;
}

/** @param {import('./cards.mjs').Card} card @param {number} expected */
function showCard(card, expected) {
  const source = locale === 'de' ? card.de : card.en;
  const pieces = parts(source);
  shown = { node: card.id, question: source, answer: pieces.filter(({ kind }) => kind === 'blank').map(({ text }) => text).join(', '), expected };
  const text = element('p', 'card', ...pieces.flatMap(({ kind, text: piece }) => {
    if (kind === 'text') return raised(piece);
    const blank = element('span', 'blank', '\u00a0');
    blank.setAttribute('role', 'img');
    blank.setAttribute('aria-label', t('blank'));
    return [blank];
  }));
  const feedback = element('div', 'feedback');
  const reveal = button(t('reveal'), () => {
    // How long it took to recall, not how long to rate.
    const ms = Math.round(performance.now() - since);
    const answers = pieces.filter(({ kind }) => kind === 'blank');
    text.querySelectorAll('.blank').forEach((blank, index) => {
      blank.removeAttribute('role');
      blank.removeAttribute('aria-label');
      blank.replaceChildren(...raised(answers[index].text));
    });
    const buttons = RATINGS.map(({ score, label }) => button(label(), () => { record(score, { ms }); next(); }));
    reveal.replaceWith(choices('ratings', t('ratings'), buttons));
    keys = Object.fromEntries(buttons.map((node, index) => [String(index + 1), () => node.click()]));
    /** @type {HTMLElement} */ (stage.querySelector('.question')).focus({ preventScroll: true });
  }, 'primary reveal');
  stage.replaceChildren(question(text), reveal, feedback);
  keys = { ' ': () => reveal.click(), Enter: () => reveal.click() };
}

/** @param {import('./generators.mjs').Generator} generator @param {number} expected */
function showCalculation(generator, expected) {
  const { task, formula, answer, wrong, solution } = generator.make(random, t);
  const options = random.shuffled([answer, ...wrong]);
  const asked = [task, formula].filter(Boolean).join(': ');
  shown = { node: generator.id, question: asked, options, answer, expected };
  const feedback = element('div', 'feedback');
  feedback.setAttribute('role', 'status');
  const buttons = options.map(option => button(option, () => {
    if (!shown || shown.given !== undefined) return;
    shown.given = option;
    const right = option === answer;
    record(right ? 1 : -1, { question: asked, options, answer, given: option });
    buttons.forEach((node, index) => {
      node.disabled = true;
      if (options[index] === answer) node.classList.add('correct');
      else if (options[index] === option) node.classList.add('wrong');
    });
    const onward = button(t('next'), next, 'primary');
    feedback.append(element('p', 'verdict', ...raised(right ? t('right') : t('wrong', { answer }))), element('p', 'solution', ...raised(solution)), onward);
    keys = { ' ': next, Enter: next };
    onward.focus({ preventScroll: true });
  }));
  stage.replaceChildren(
    question(element('p', 'task', task), ...formula ? [element('p', 'formula', ...raised(formula))] : []),
    choices('answers', t('answers'), buttons), feedback,
  );
  keys = Object.fromEntries(buttons.map((node, index) => [String(index + 1), () => node.click()]));
}

addEventListener('keydown', event => {
  if (dialog.open || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  // Enter and space on a button press that button.
  if ((event.key === 'Enter' || event.key === ' ') && /** @type {Element | null} */ (event.target)?.closest?.('button')) return;
  const act = Object.hasOwn(keys, event.key) ? keys[event.key] : undefined;
  if (!act) return;
  event.preventDefault();
  act();
});

// Notes on exercises, kept with the view's preferences.

/** @returns {Note[]} */
const notes = () => state.get('notes') ?? [];
/** A card's blanks and superscripts as plain text. @param {string} source */
const plain = source => source.replace(/\[\[(.+?)\]\]/gu, '…').replace(/\^\{(.+?)\}/gu, '^$1');

function listNotes() {
  $('#saved').hidden = !notes().length;
  $('#note-list').replaceChildren(...[...notes()].reverse().map(note => {
    const remove = button('✕', () => {
      state.set('notes', notes().filter(({ id }) => id !== note.id));
      listNotes();
      noteField.focus();
    });
    remove.setAttribute('aria-label', t('notes.delete'));
    remove.title = t('notes.delete');
    return element('li', '', element('div', '', element('p', 'about', plain(note.question)), element('p', '', note.text)), remove);
  }));
}

let openedAt = 0;
$('#open-notes').onclick = () => {
  if (!shown) return;
  openedAt = performance.now();
  $('#note-about').textContent = plain(shown.question);
  saveNote.disabled = !noteField.value.trim();
  listNotes();
  dialog.showModal();
  noteField.focus();
};
dialog.addEventListener('close', () => { since += performance.now() - openedAt; });
// A click on the backdrop lands on the dialog itself, outside its box.
dialog.addEventListener('click', event => {
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  if (event.target === dialog && (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)) dialog.close();
});
$('#close-notes').onclick = () => dialog.close();
noteField.oninput = () => { saveNote.disabled = !noteField.value.trim(); };

/** Keeps what is written as a note on the exercise in view. */
function keepNote() {
  const text = noteField.value.trim();
  if (!shown || !text) return;
  state.set('notes', [...notes(), { id: `${Date.now()}-${notes().length}`, at: new Date().toISOString(), text, ...shown }]);
  noteField.value = '';
  saveNote.disabled = true;
  listNotes();
}
saveNote.onclick = () => {
  keepNote();
  noteField.focus();
};

$('#download').onclick = () => {
  // What was written but not saved belongs in the file too.
  keepNote();
  const now = new Date();
  const standing = survey(graph, learner, now);
  const file = {
    format: 'it-security-feedback/1', exported: now.toISOString(), locale,
    notes: notes(),
    exercises: [...graph.nodes.values()].map(({ id, kind, difficulty }) => ({ id, kind, difficulty, ...standing.get(id), practised: learner.counts.get(id) ?? 0 })),
    edges: graph.edges,
    events: history().map(({ at, score, data }) => ({ at: new Date(at).toISOString(), score, ...data })),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `it-security-${now.toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

void historyReady().then(() => {
  learner = replay(graph, history());
  next();
});
