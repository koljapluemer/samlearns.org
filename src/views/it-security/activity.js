import { datasetSession, history, learn, loadProblem, locale, localize, state, t, topics } from 'theadoc';
import { Random } from './generators.mjs';
import { deckGraph } from './graph.mjs';
import { beginner, choose, isSolid, replay, survey, take } from './learner.mjs';
import { blanks, math, plain, rich } from './text.mjs';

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
/** The exercises, once the deck has loaded. @type {import('./graph.mjs').Graph} */
let graph = deckGraph([], { blocks: {}, supports: {} });
/** What an exercise is about, by exercise id and language. @type {Record<string, Record<string, string>>} */
let explanations = {};
/** A text of the deck in the view's language, else in English. @param {Record<string, string> | undefined} text */
const inLanguage = text => text?.[locale] ?? text?.en;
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
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onclick;
  return node;
}

/** An answer; numbers look as they do in formulas. @param {string} text @returns {Node} */
const answerText = text => /^−?\d+$/u.test(text) ? math(text) : document.createTextNode(text);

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
  else if (explained().includes(node.id) || isSolid(node, learner, expected)) showCalculation(node.generator, expected);
  else showExplanation(node.generator, expected);
  since = performance.now();
  if (moveFocus) /** @type {HTMLElement} */ (stage.querySelector('.question')).focus({ preventScroll: true });
}

/** @param {HTMLElement[]} content */
function question(...content) {
  const node = element('div', 'question', ...content);
  node.tabIndex = -1;
  return node;
}

/** The calculations whose explanation was shown before them. @returns {string[]} */
const explained = () => state.get('explained') ?? [];
/** @param {string} id */
const explanationOf = id => inLanguage(explanations[id]);
/** @param {string} source */
const paragraphs = source => source.split('\n').map(text => element('p', '', ...rich(text)));

/** An exercise's explanation, folded up. @param {string} id @returns {HTMLElement[]} */
function explanation(id) {
  const source = explanationOf(id);
  return source ? [element('details', 'explanation', element('summary', '', t('explanation')), ...paragraphs(source))] : [];
}

/** Explains a kind of calculation before its first question. @param {import('./generators.mjs').Generator} generator @param {number} expected */
function showExplanation(generator, expected) {
  const source = explanationOf(generator.id) ?? '';
  shown = { node: generator.id, question: source.replaceAll('\n', ' '), answer: '', expected };
  const start = () => {
    state.set('explained', [...explained(), generator.id]);
    const moveFocus = stage.contains(document.activeElement);
    showCalculation(generator, expected);
    since = performance.now();
    if (moveFocus) /** @type {HTMLElement} */ (stage.querySelector('.question')).focus({ preventScroll: true });
  };
  stage.replaceChildren(question(element('div', 'lesson', ...paragraphs(source))), button(t('start'), start, 'primary reveal'));
  keys = { ' ': start, Enter: start };
}

/** @param {import('./graph.mjs').Card} card @param {number} expected */
function showCard(card, expected) {
  const source = inLanguage(card.text) ?? '';
  shown = { node: card.id, question: source, answer: blanks(source).join(', '), expected };
  const text = element('p', 'card', ...rich(source, { blank: t('blank') }));
  const feedback = element('div', 'feedback');
  const reveal = button(t('reveal'), () => {
    // How long it took to recall, not how long to rate.
    const ms = Math.round(performance.now() - since);
    text.replaceChildren(...rich(source, { revealed: true }));
    feedback.append(...explanation(card.id));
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
  const buttons = options.map(option => {
    const node = button('', () => {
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
      feedback.append(element('p', 'verdict', ...right ? [t('right')] : rich(t('wrong', { answer: /^−?\d+$/u.test(answer) ? `$${answer}$` : answer }))), element('p', 'solution', math(solution)), onward);
      keys = { ' ': next, Enter: next };
      onward.focus({ preventScroll: true });
    });
    node.append(answerText(option));
    return node;
  });
  stage.replaceChildren(
    question(element('p', 'task', ...rich(task)), ...formula ? [element('p', 'formula', math(formula))] : []),
    choices('answers', t('answers'), buttons), feedback, ...explanation(generator.id),
  );
  keys = Object.fromEntries(buttons.map((node, index) => [String(index + 1), () => node.click()]));
}

addEventListener('keydown', event => {
  if (dialog.open || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  // Enter and space on a button press that button, or unfold the explanation.
  if ((event.key === 'Enter' || event.key === ' ') && /** @type {Element | null} */ (event.target)?.closest?.('button, summary')) return;
  const act = Object.hasOwn(keys, event.key) ? keys[event.key] : undefined;
  if (!act) return;
  event.preventDefault();
  act();
});

// Notes on exercises, kept with the view's preferences.

/** @returns {Note[]} */
const notes = () => state.get('notes') ?? [];

let openedAt = 0;
$('#open-notes').onclick = () => {
  if (!shown) return;
  openedAt = performance.now();
  $('#note-about').textContent = plain(shown.question, '…');
  saveNote.disabled = !noteField.value.trim();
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
}
saveNote.onclick = () => {
  keepNote();
  dialog.close();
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

// The deck: cards, explanations and the edges between exercises. The session waits for the history.
datasetSession({
  slots: { deck: 'required' },
  async load({ deck }) {
    const pack = /** @type {import('theadoc').Pack} */ (deck);
    const [cards, edges, texts] = await Promise.all([pack.json('cards.json'), pack.json('graph.json'), pack.json('explanations.json')]);
    return { graph: deckGraph(cards, edges), explanations: texts };
  },
  start(data) {
    graph = data.graph;
    explanations = data.explanations;
    learner = replay(graph, history());
    next();
  },
  onStatus(status) {
    if (status.state === 'ready') return;
    keys = {};
    stage.replaceChildren(status.state === 'error' ? loadProblem(status, t('load.failed')) : element('p', 'loading', t('load.loading')));
  },
});
