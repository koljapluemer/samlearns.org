import { datasetSetup } from 'theadoc';
import { datasetSession, history, learn, loadProblem, normalizeRef, query, topics } from 'theadoc';
import { createPlayer } from './player.mjs';
import { pick, reviewsFrom, shouldCheck } from './scheduler.mjs';

/**
 * @typedef {import('./scheduler.mjs').Clip & { title: string, channel: string }} Clip
 * @typedef {{ language: string, name: string, dir: string }} Meta
 * @typedef {{ meta: Meta, clips: Clip[], ranks: Record<string, number> }} Clips
 */

/** The learning event score of each gist grade: missed it, caught part of it, understood. */
const SCORES = /** @type {const} */ ([-2, -1, 1]);

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const panel = node('panel');
const cover = node('cover');
const startButton = /** @type {HTMLButtonElement} */ (node('start'));
const notice = node('notice');
const replayButton = /** @type {HTMLButtonElement} */ (node('replay'));
const revealButton = /** @type {HTMLButtonElement} */ (node('reveal'));
const skipButton = /** @type {HTMLButtonElement} */ (node('skip'));
const caption = node('caption');
const rate = node('rate');
const check = node('check');
const statusNode = node('status');

/** @type {Clips | undefined} */
let data;
/** @type {Map<string, number>} */
let hints = new Map();
/** @type {Clip | undefined} */
let clip;
/** @type {ReturnType<typeof createPlayer> | undefined} */
let player;
/** Whether the learner has started playback in this visit; until then YouTube is not contacted. */
let started = false;
let playWhenReady = false;
let plays = 0;
let revealed = false;
let playing = false;
/** Clips YouTube cannot play here, left out for this visit. */
const skip = new Set();

/** @param {string} [text] */
function setStatus(text = '') {
  statusNode.textContent = text;
}

const begin = () => datasetSession({
  slots: { clips: 'required' },
  async load({ clips }) {
    const pack = /** @type {import('theadoc').Pack} */ (clips);
    const [list, ranks] = await Promise.all([pack.json('clips.json'), pack.json('ranks.json')]);
    return /** @type {Clips} */ ({ meta: pack.meta, clips: list, ranks });
  },
  async start(loaded, _scoped, signal) {
    data = loaded;
    caption.lang = loaded.meta.language;
    hints = await wordHints(loaded);
    if (signal.aborted) return;
    next();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      data = clip = undefined;
      player?.destroy();
      player = undefined;
      panel.hidden = true;
      setStatus('Loading…');
    } else if (status.state === 'error') {
      statusNode.replaceChildren(loadProblem(status, 'Could not load the clips.'));
    }
  },
});

/** The signal namespace of the clips' words, such as `ita-word`. @param {Clips} clips */
const wordNamespace = clips => `${clips.meta.language}-word`;

/**
 * How well each of the clips' words went in other views: the share of their
 * scored events that succeeded.
 * @param {Clips} clips
 */
async function wordHints(clips) {
  const summaries = await query({ ns: wordNamespace(clips), limit: 500 });
  /** @type {Map<string, number>} */
  const byRef = new Map();
  for (const { ref, meanScore } of summaries) if (meanScore !== null) byRef.set(ref, meanScore);
  /** @type {Map<string, number>} */
  const result = new Map();
  for (const word of new Set(clips.clips.flatMap(item => item.words))) {
    const hint = byRef.get(normalizeRef(`${wordNamespace(clips)}:${word}`) ?? '');
    if (hint !== undefined) result.set(word, hint);
  }
  return result;
}

const reviews = () => (data ? reviewsFrom(history(), data.meta.language) : []);

function next() {
  if (!data) return;
  const index = pick(data.clips, reviews(), { ranks: data.ranks, hints, now: Date.now() }, { skip });
  player?.destroy();
  player = undefined;
  if (index === undefined) {
    clip = undefined;
    panel.hidden = true;
    dim('None of these clips can play here right now.');
    return;
  }
  show(data.clips[index]);
}

/** @param {Clip} next */
function show(next) {
  clip = next;
  plays = 0;
  revealed = playing = false;
  caption.textContent = next.text;
  caption.hidden = rate.hidden = check.hidden = skipButton.hidden = true;
  replayButton.disabled = revealButton.disabled = true;
  credit(next);
  panel.hidden = false;
  setStatus();
  progressLine();
  if (started) load(true);
  else {
    dim();
    startButton.textContent = 'Play';
    startButton.hidden = false;
  }
}

/** @param {Clip} item */
function credit(item) {
  const link = document.createElement('a');
  link.href = `https://www.youtube.com/watch?v=${encodeURIComponent(item.video)}&t=${Math.floor(item.start)}s`;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = item.title;
  node('credit').replaceChildren('From ', link, ` by ${item.channel}`);
}

/** Shows a message over the video, or just darkens it. @param {string} [text] */
function dim(text) {
  cover.classList.add('dim');
  startButton.hidden = true;
  notice.textContent = text ?? '';
  notice.hidden = !text;
}

function undim() {
  cover.classList.remove('dim');
  startButton.hidden = notice.hidden = true;
}

/** Creates the player for the current clip. @param {boolean} autoplay */
function load(autoplay) {
  if (!clip) return;
  const current = clip;
  playWhenReady = autoplay;
  player?.destroy();
  player = createPlayer(node('player'), current, (event, detail) => {
    if (clip !== current) return;
    if (event === 'ready') {
      if (playWhenReady) play();
      else replayButton.disabled = false;
    } else if (event === 'playing') {
      playing = true;
      replayButton.disabled = true;
      undim();
    } else if (event === 'ended') ended();
    else unplayable(event, detail);
  });
}

function play() {
  if (!player?.ready) {
    playWhenReady = true;
    return;
  }
  player.play();
}

function ended() {
  if (!playing) return;
  playing = false;
  plays += 1;
  replayButton.disabled = false;
  revealButton.disabled = revealed;
  if (check.hidden) rate.hidden = false;
}

/** @param {'unavailable' | 'unreachable'} event @param {unknown} code */
function unplayable(event, code) {
  if (!clip) return;
  player = undefined;
  playing = false;
  rate.hidden = check.hidden = true;
  if (event === 'unavailable') {
    console.info('[listening-clips] YouTube cannot play', clip.video, 'error', code);
    skip.add(clip.id);
    dim('YouTube cannot play this clip here.');
    skipButton.textContent = 'Next clip';
  } else {
    dim('YouTube does not answer. Check your connection.');
    startButton.textContent = 'Try again';
    startButton.hidden = false;
    skipButton.textContent = 'Another clip';
  }
  skipButton.hidden = false;
}

/** @param {0 | 1 | 2} grade */
function grade(grade) {
  if (!data || !clip || rate.hidden) return;
  const clips = data;
  const language = clips.meta.language;
  const review = { plays, revealed };
  learn({
    about: topics, score: SCORES[grade],
    data: { kind: 'gist', language, clip: clip.id, grade, plays, revealed, target: clip.lemma },
  });
  if (grade === 2 && plays === 1 && !revealed) {
    const refs = [...new Set(clip.words)].map(word => `${wordNamespace(clips)}:${word}`);
    for (let i = 0; i < refs.length; i += 32) learn({ about: refs.slice(i, i + 32), score: 1 });
  }
  rate.hidden = true;
  progressLine();
  if (shouldCheck(reviews().length, review)) {
    node('check-question').textContent = clip.form === clip.lemma
      ? `Did you hear «${clip.form}»?`
      : `Did you hear «${clip.form}» (${clip.lemma})?`;
    check.hidden = false;
  } else next();
}

/** @param {'yes' | 'no' | 'skip'} answer */
function answer(answer) {
  if (!data || !clip || check.hidden) return;
  if (answer !== 'skip') {
    const heard = answer === 'yes';
    learn({
      about: [`${wordNamespace(data)}:${clip.lemma}`], score: heard ? 1 : -1,
      data: { kind: 'check', language: data.meta.language, clip: clip.id, heard },
    });
  }
  next();
}

function reveal() {
  if (!clip || plays === 0) return;
  revealed = true;
  caption.hidden = false;
  revealButton.disabled = true;
}

function progressLine() {
  if (!data) return;
  const rated = reviews().length;
  node('progress').textContent = `${data.meta.name} · ${rated} ${rated === 1 ? 'clip' : 'clips'} rated`;
}

startButton.addEventListener('click', () => {
  started = true;
  startButton.hidden = true;
  notice.hidden = true;
  load(true);
});
replayButton.addEventListener('click', play);
revealButton.addEventListener('click', reveal);
skipButton.addEventListener('click', next);
for (const button of rate.querySelectorAll('button')) {
  button.addEventListener('click', () => grade(/** @type {0 | 1 | 2} */ (Number(/** @type {HTMLElement} */ (button).dataset.grade))));
}
for (const button of check.querySelectorAll('button')) {
  button.addEventListener('click', () => answer(/** @type {'yes' | 'no' | 'skip'} */ (/** @type {HTMLElement} */ (button).dataset.heard)));
}
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || panel.hidden) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.defaultPrevented) return;
  const key = event.key.toLowerCase();
  if (!check.hidden) {
    if (key === 'y') answer('yes');
    else if (key === 'n') answer('no');
    return;
  }
  if (key === 'r' && !replayButton.disabled) play();
  else if (key === 'c') reveal();
  else if (!rate.hidden && ['1', '2', '3'].includes(key)) grade(/** @type {0 | 1 | 2} */ (3 - Number(key)));
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
void datasetSetup('clips', () => { session ??= begin(); });
