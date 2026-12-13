import { datasetPicker, datasetSession, history, learn, loadProblem, topics } from 'theadoc';
import { draw, isStruggling, letterEvidence, replay } from './scheduler.mjs';

/** @typedef {import('./scheduler.mjs').Word} Word */
/** @typedef {{ word: Word, hinted: boolean, revealed: boolean, tripped: Set<string> }} Attempt */

/** @param {string} selector */
const element = selector => /** @type {HTMLElement} */ (document.querySelector(selector));
const prompt = element('#prompt');
const status = element('#status');
const again = element('#again');
const practice = element('#practice');
const wordText = element('#word');
const marking = element('#marking');
const letters = element('#letters');
const picture = element('#picture');
const image = /** @type {HTMLImageElement} */ (element('#picture img'));
const credit = element('#picture figcaption');
const reveal = element('#reveal');
const answer = element('#answer');
const audio = /** @type {HTMLAudioElement} */ (element('audio'));
const replayButton = element('#replay');
const audioStatus = element('#audio-status');
const ratings = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('#ratings button')]);

element('#credits').append(datasetPicker('words'));

/** @type {Attempt | undefined} */
let attempt;

function clear() {
  attempt = undefined;
  practice.hidden = again.hidden = true;
  audio.pause();
  audio.removeAttribute('src');
  audioStatus.textContent = '';
}

/** @param {string} letter */
const letterRef = letter => ({ ref: `letter:${letter}`, label: letter });

datasetSession({
  slots: { words: 'required' },
  async load({ words: pack }) {
    if (!pack) throw Error('Missing words dataset');
    return { pack, rows: /** @type {Word[]} */ (await pack.json('words.json')) };
  },
  start({ pack, rows }, _state, signal) {
    const words = new Map(rows.map(word => [word.id, word]));
    const { lang, dir } = pack.meta;
    const segmenter = new Intl.Segmenter(lang, { granularity: 'grapheme' });
    for (const target of [wordText, letters]) {
      target.lang = lang;
      target.dir = dir;
    }

    /** Loads the word's picture without showing it. @param {Word} word @returns {Promise<boolean>} */
    async function loadPicture(word) {
      image.removeAttribute('src');
      credit.textContent = word.imageCredit ?? '';
      if (!word.image) return false;
      try {
        const url = await pack.blobUrl(word.image);
        if (signal.aborted || shown !== word) return false;
        image.src = url;
        await image.decode();
        return true;
      } catch {
        return false;
      }
    }

    /** The word being shown, also while its picture still loads. @type {Word | undefined} */
    let shown;
    /** @type {Promise<boolean>} */
    let pictureReady = Promise.resolve(false);

    /** @param {string} [last] */
    async function next(last) {
      const progress = replay(history(), words, pack.id);
      const word = draw(words, progress, last);
      clear();
      shown = word;
      if (!word) {
        status.textContent = 'Nothing due right now.';
        again.hidden = false;
        return;
      }
      pack.prefetch([word.audio]);
      pictureReady = loadPicture(word);
      let hinted = false;
      if (word.image && isStruggling(progress, word.id)) {
        status.textContent = 'Loading picture…';
        hinted = await pictureReady;
        if (signal.aborted || shown !== word) return;
      }
      status.textContent = '';
      attempt = { word, hinted, revealed: false, tripped: new Set() };
      wordText.textContent = word.text;
      wordText.hidden = reveal.hidden = false;
      marking.hidden = answer.hidden = true;
      picture.hidden = !hinted;
      practice.hidden = false;
    }

    /** @param {Attempt} current */
    function letterButtons({ word, tripped }) {
      const buttons = [...segmenter.segment(word.text)].map(({ segment }, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = segment;
        button.setAttribute('aria-pressed', 'false');
        const letter = word.letters[index];
        button.onclick = () => {
          if (!tripped.delete(letter)) tripped.add(letter);
          buttons.forEach((other, position) => {
            other.setAttribute('aria-pressed', String(tripped.has(word.letters[position])));
          });
        };
        return button;
      });
      return buttons;
    }

    async function play() {
      const current = attempt;
      if (!current?.revealed) return;
      try {
        if (!audio.hasAttribute('src')) {
          audioStatus.textContent = 'Loading audio…';
          const url = await pack.blobUrl(current.word.audio);
          if (signal.aborted || attempt !== current) return;
          audio.src = url;
        }
        audioStatus.textContent = '';
        audio.currentTime = 0;
        await audio.play();
      } catch (error) {
        const { name } = /** @type {Error} */ (error);
        if (signal.aborted || attempt !== current || name === 'AbortError') return;
        if (name === 'NotAllowedError') {
          audioStatus.textContent = 'Press Replay to start audio.';
        } else {
          audio.removeAttribute('src');
          audioStatus.textContent = 'Could not play this word. Press Replay to retry.';
        }
      }
    }

    function showAnswer() {
      const current = attempt;
      if (!current || current.revealed) return;
      current.revealed = true;
      const moveFocus = reveal.contains(document.activeElement);
      letters.replaceChildren(...letterButtons(current));
      wordText.hidden = reveal.hidden = true;
      marking.hidden = answer.hidden = false;
      if (moveFocus) replayButton.focus();
      void pictureReady.then(ready => {
        if (!signal.aborted && attempt === current) picture.hidden = !ready;
      });
      void play();
    }

    /** @param {import('theadoc/srs').Score} score */
    function rate(score) {
      if (!attempt?.revealed) return;
      const { word, hinted } = attempt;
      const tripped = [...attempt.tripped];
      attempt = undefined;
      learn({ about: topics, score, data: { dataset: pack.id, word: word.id, hinted, tripped } });
      const { credited, missed } = letterEvidence(word.letters, score, hinted, tripped);
      if (credited.length) learn({ about: credited.map(letterRef), score: 1, data: { letters: word.id } });
      if (missed.length) learn({ about: missed.map(letterRef), score: -1, data: { letters: word.id } });
      prompt.focus({ preventScroll: true });
      void next(word.id);
    }

    again.onclick = () => {
      prompt.focus({ preventScroll: true });
      void next();
    };
    reveal.onclick = showAnswer;
    replayButton.onclick = () => void play();
    for (const button of ratings) button.onclick = () => rate(/** @type {import('theadoc/srs').Score} */ (Number(button.dataset.score)));
    addEventListener('keydown', event => {
      if (!attempt || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const origin = /** @type {Element | null} */ (event.target);
      if (origin?.closest?.('input, select, textarea, [contenteditable], dialog')) return;
      if (event.code === 'Space') {
        if (origin?.closest?.('button, summary, a')) return;
        event.preventDefault();
        if (attempt.revealed) void play();
        else showAnswer();
      } else if (/^[1-4]$/.test(event.key) && attempt.revealed) {
        event.preventDefault();
        ratings[Number(event.key) - 1].click();
      }
    }, { signal });

    void next();
  },
  onStatus(update) {
    if (update.state === 'ready') return;
    clear();
    if (update.state === 'error') status.replaceChildren(loadProblem(update, 'Could not load the words.'));
    else status.textContent = 'Loading words…';
  },
});
