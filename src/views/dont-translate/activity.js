import { datasetSession, datasetSetup, history, learn, loadProblem, topics } from 'theadoc';
import { draw, replay } from './scheduler.mjs';

/** @typedef {import('./scheduler.mjs').Item} Item */
/** @typedef {'memorize' | 'recall' | 'revealed'} Phase */

const MEMORIZE_MS = 5000;

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const prompt = node('prompt');
const status = node('status');
const again = node('again');
const practice = node('practice');
const picture = /** @type {HTMLImageElement} */ (node('picture'));
const wordText = node('word');
const countdown = /** @type {HTMLProgressElement} */ (node('countdown'));
const reveal = node('reveal');
const done = node('done');
const ratings = node('ratings');
const scoreButtons = /** @type {HTMLButtonElement[]} */ ([...ratings.querySelectorAll('button')]);

countdown.max = MEMORIZE_MS;

/** @type {import('./scheduler.mjs').Draw | undefined} */
let current;
/** @type {Phase} */
let phase = 'recall';

function clear() {
  current = undefined;
  practice.hidden = again.hidden = true;
  prompt.textContent = '';
}

/** @param {Phase} next */
function setPhase(next) {
  if (!current) return;
  const { direction, isNew } = current;
  const moveFocus = practice.contains(document.activeElement);
  phase = next;
  const recalling = phase === 'recall';
  picture.hidden = recalling && direction === 'w2i';
  wordText.hidden = recalling && direction === 'i2w';
  picture.alt = recalling ? 'Picture to name' : '';
  countdown.hidden = phase !== 'memorize';
  reveal.hidden = !recalling;
  done.hidden = !(phase === 'revealed' && isNew);
  ratings.hidden = !(phase === 'revealed' && !isNew);
  if (phase === 'memorize') prompt.textContent = 'Memorize this';
  else if (recalling) prompt.textContent = direction === 'w2i' ? 'Picture what this means' : 'What is this called?';
  if (moveFocus) prompt.focus({ preventScroll: true });
}

/** Counts down while the card can be seen, then hides its answer. */
function memorize() {
  const card = current;
  let remaining = MEMORIZE_MS;
  let last = performance.now();
  countdown.value = remaining;
  /** @param {number} now */
  function tick(now) {
    if (current !== card) return;
    // Frames stop in a hidden tab, so one long gap counts as a short one.
    if (!document.querySelector('dialog[open]')) remaining -= Math.min(Math.max(0, now - last), 100);
    last = now;
    countdown.value = Math.max(0, remaining);
    if (remaining > 0) requestAnimationFrame(tick);
    else setPhase('recall');
  }
  requestAnimationFrame(tick);
}

const begin = () => datasetSession({
  slots: { words: 'required', pictures: 'required' },
  async load({ words, pictures }) {
    if (!words || !pictures) throw Error('Missing dataset');
    return { words, pictures, items: /** @type {Item[]} */ (await words.json('words.json')) };
  },
  async start({ words, pictures, items }, _state, signal) {
    const { language, lang, dir } = words.meta;
    wordText.lang = lang;
    wordText.dir = dir;

    /** @param {{ id: string, isNew: boolean }} [last] */
    async function next(last) {
      const card = draw(items, replay(history(), words.id), last);
      clear();
      status.textContent = '';
      if (!card) {
        status.textContent = 'Nothing due right now.';
        again.hidden = false;
        return;
      }
      try {
        const url = await pictures.blobUrl(`${card.item.id}.webp`);
        if (signal.aborted) return;
        picture.src = url;
        await picture.decode();
      } catch (error) {
        if (signal.aborted) return;
        console.error(error);
        status.textContent = 'Could not load the picture.';
        again.hidden = false;
        return;
      }
      if (signal.aborted) return;
      current = card;
      wordText.textContent = card.item.text;
      practice.hidden = false;
      setPhase(card.isNew ? 'memorize' : 'recall');
      if (card.isNew) memorize();
    }

    /** Records the card as rated, or without a score as memorized. @param {import('theadoc/srs').Score} [score] */
    function finish(score) {
      if (!current || phase !== 'revealed' || current.isNew !== (score === undefined)) return;
      const { item: { id, words: lemmas = [] }, direction, isNew } = current;
      const about = [...lemmas.map(lemma => ({ ref: `${language}-word:${lemma}`, label: lemma })), ...topics];
      learn({ about, score, data: { dataset: words.id, picture: id, direction } });
      prompt.focus({ preventScroll: true });
      void next({ id, isNew });
    }

    again.onclick = () => {
      prompt.focus({ preventScroll: true });
      void next();
    };
    reveal.onclick = () => setPhase('revealed');
    done.onclick = () => finish();
    for (const button of scoreButtons) {
      button.onclick = () => finish(/** @type {import('theadoc/srs').Score} */ (Number(button.dataset.score)));
    }
    addEventListener('keydown', event => {
      if (!current || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const origin = /** @type {Element | null} */ (event.target);
      if (document.querySelector('dialog[open]')) return;
      if (event.code === 'Space') {
        if (origin?.closest?.('button, summary, a')) return;
        event.preventDefault();
        if (phase === 'recall') setPhase('revealed');
        else if (phase === 'revealed' && current.isNew) finish();
      } else if (/^[1-4]$/.test(event.key) && phase === 'revealed' && !current.isNew) {
        event.preventDefault();
        scoreButtons[Number(event.key) - 1].click();
      }
    }, { signal });

    await next();
  },
  onStatus(update) {
    if (update.state === 'ready') return;
    clear();
    if (update.state === 'error') status.replaceChildren(loadProblem(update, 'Could not load the words and pictures.'));
    else status.textContent = 'Loading words…';
  },
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
void datasetSetup('words', () => { session ??= begin(); });
