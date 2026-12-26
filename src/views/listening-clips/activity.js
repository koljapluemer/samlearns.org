import {
  datasetSession, history, learn, loadProblem, localize, normalizeRef, query, state, t, topics,
} from 'theadoc';
import { createVideoPlayer, createYouTubePlayer } from './player.mjs';
import { GRADES, pick, reviewsFrom } from './scheduler.mjs';

/**
 * @typedef {import('./scheduler.mjs').Clip & {
 *   ratio: number, file?: string, video?: string, title?: string,
 * }} Clip file: a drawn clip's video in the dataset; video: a YouTube video's id
 * @typedef {{
 *   pack: import('theadoc').Pack, language: string, clips: Clip[], ranks: Record<string, number>, stills: Record<string, string>,
 * }} Clips
 * @typedef {'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'problem'} Phase
 *   ready: waits for a tap before it plays the first time
 */

/** The learning event score of each grade: missed, partly, understood. */
const SCORES = /** @type {const} */ ([-2, -1, 1]);
const PLAY = 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z';
const REPLAY = 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5';

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const root = node('listening');
const middle = node('middle');
const nextButton = node('next');
const removeButton = node('remove');
const revealButton = node('reveal');
const credit = /** @type {HTMLAnchorElement} */ (node('credit'));
const caption = node('caption');
const rate = node('rate');
const statusNode = node('status');
// The settings may move into the site's menu, out of this document: hold on to them.
const panel = /** @type {HTMLElement} */ (document.querySelector('[data-theadoc-settings-sidebar]'));
const youtubeInput = /** @type {HTMLInputElement} */ (panel.querySelector('[name="youtube"]'));
const restoreButton = /** @type {HTMLButtonElement} */ (panel.querySelector('[data-restore]'));

localize();

/** @type {Clips | undefined} */
let data;
/** @type {Map<string, number>} */
let hints = new Map();
/** @type {Clip | undefined} */
let clip;
let passage = 0;
/** @type {import('./player.mjs').Player | undefined} */
let player;
/** @type {Phase} */
let phase = 'loading';
let plays = 0;
/** Whether the caption was ever shown for this clip, and whether it is now. */
let revealed = false;
let captioned = false;
/** Whether the learner has tapped in this visit: browsers play sound only after that. */
let tapped = false;
/** The same for a YouTube clip: until then YouTube is not contacted. */
let youtubeTapped = false;
/** Clips that cannot play here, left out for this visit. @type {Set<string>} */
const broken = new Set();
/** @type {string | undefined} */
let stillUrl;

const youtube = () => state.get('youtube') !== false;
const reviews = () => (data ? reviewsFrom(history(), data.language) : []);
/** The signal namespace of the clips' words, such as `ita-word`. @param {Clips} clips */
const wordNamespace = clips => `${clips.language}-word`;

datasetSession({
  slots: { clips: 'required' },
  async load({ clips }) {
    const pack = /** @type {import('theadoc').Pack} */ (clips);
    const [list, ranks, stills] = await Promise.all(['clips.json', 'ranks.json', 'stills.json'].map(path => pack.json(path)));
    return /** @type {Clips} */ ({ pack, language: pack.meta.language, clips: list, ranks, stills });
  },
  async start(loaded, _scoped, signal) {
    const found = await wordHints(loaded);
    if (signal.aborted) return;
    data = loaded;
    hints = found;
    caption.lang = loaded.language.slice(0, 2);
    showSettings();
    // `#clip=<id>` opens with that clip.
    const wanted = new URLSearchParams(location.hash.slice(1)).get('clip');
    const linked = loaded.clips.findIndex(item => item.id === wanted);
    if (linked >= 0) show({ clip: linked, passage: 0 });
    else next();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      close();
      data = clip = undefined;
      enter('loading');
    } else if (status.state === 'error') {
      enter('problem');
      statusNode.replaceChildren(loadProblem(status, t('problem.load')));
    }
  },
});

/**
 * How well each of the clips' words went in other views: the share of their
 * scored events that succeeded.
 * @param {Clips} clips
 */
async function wordHints(clips) {
  const summaries = await query({ ns: wordNamespace(clips), limit: 500 });
  const byRef = new Map(summaries.flatMap(({ ref, meanScore }) => (meanScore === null ? [] : [[ref, meanScore]])));
  /** @type {Map<string, number>} */
  const result = new Map();
  if (!byRef.size) return result;
  for (const word of new Set(clips.clips.flatMap(item => item.passages.flatMap(({ words }) => words)))) {
    const hint = byRef.get(normalizeRef(`${wordNamespace(clips)}:${word}`) ?? '');
    if (hint !== undefined) result.set(word, hint);
  }
  return result;
}

function close() {
  player?.destroy();
  player = undefined;
}

function next() {
  if (!data) return;
  const choice = pick(data.clips, reviews(), { ranks: data.ranks, hints, now: Date.now() }, {
    skip: item => broken.has(item.id) || (!youtube() && !(/** @type {Clip} */ (item).file)),
  });
  close();
  if (choice) show(choice);
  else {
    clip = undefined;
    enter('problem', t('problem.none'));
  }
}

/** @param {import('./scheduler.mjs').Choice} choice */
function show(choice) {
  if (!data) return;
  close();
  clip = data.clips[choice.clip];
  passage = choice.passage;
  plays = 0;
  revealed = captioned = false;
  still(data.stills[clip.id]);
  node('screen').style.setProperty('--ratio', String(clip.ratio));
  root.toggleAttribute('data-drawn', Boolean(clip.file));
  caption.textContent = clip.passages[passage].text;
  if (clip.video) {
    credit.href = `https://www.youtube.com/watch?v=${encodeURIComponent(clip.video)}&t=${Math.floor(clip.passages[passage].start)}s`;
    credit.textContent = `${clip.channel} · ${clip.title}`;
    credit.title = credit.textContent;
  }
  if (clip.file || youtubeTapped) void load();
  else enter('ready');
}

/** The clip's picture, behind the video and until it shows. @param {string} base64 */
function still(base64) {
  if (stillUrl) URL.revokeObjectURL(stillUrl);
  stillUrl = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], { type: 'image/webp' }));
  for (const id of ['backdrop', 'poster']) node(id).style.backgroundImage = `url("${stillUrl}")`;
}

/** Creates the player for the current clip, which plays once it is ready and allowed to. */
async function load() {
  if (!data || !clip) return;
  const current = clip;
  const { pack } = data;
  enter('loading');
  /** @param {import('./player.mjs').PlayerEvent} event @param {unknown} [detail] */
  const hear = (event, detail) => {
    if (clip !== current) return;
    if (event === 'ready') {
      if (tapped) player?.play();
      else enter('ready');
    } else if (event === 'playing') enter('playing');
    else if (event === 'blocked') {
      tapped = false;
      enter('ready');
    } else if (event === 'ended') {
      plays += 1;
      enter('ended');
    } else if (event === 'unavailable') {
      console.info('[listening-clips] cannot play', current.id, detail);
      broken.add(current.id);
      next();
    } else offline();
  };
  close();
  if (current.video) {
    const { start, end } = current.passages[passage];
    player = createYouTubePlayer(node('player'), { video: current.video, start, end, title: current.title ?? '' }, hear);
    return;
  }
  try {
    const url = await pack.blobUrl(/** @type {string} */ (current.file));
    if (clip === current) player = createVideoPlayer(node('player'), url, hear);
  } catch (error) {
    console.info('[listening-clips] cannot load', current.id, error);
    if (clip === current) offline();
  }
}

function offline() {
  close();
  enter('problem', t('problem.offline'));
}

/** @param {Phase} to @param {string} [message] */
function enter(to, message = '') {
  // Focus on a control that goes away would be lost.
  const focused = document.activeElement;
  phase = to;
  root.dataset.phase = to;
  statusNode.textContent = message;
  const resting = to === 'paused' || to === 'ended';
  middle.hidden = to === 'problem' && !clip;
  middle.setAttribute('aria-label', t(to === 'ended' ? 'replay' : to === 'problem' ? 'retry' : to === 'playing' ? 'pause' : 'play'));
  node('middle-icon').setAttribute('d', to === 'loading' ? '' : to === 'ended' || to === 'problem' ? REPLAY : PLAY);
  // Once a clip has played to its end, a rating leads on.
  nextButton.hidden = !clip || plays > 0 || !['ready', 'paused', 'problem'].includes(to);
  removeButton.hidden = !clip || !resting;
  credit.hidden = !clip?.video || !(resting || to === 'ready');
  rate.hidden = !resting || plays === 0;
  caption.hidden = !resting || !captioned;
  revealButton.setAttribute('aria-expanded', String(captioned));
  if (focused instanceof HTMLElement && focused !== root && root.contains(focused) && !focused.checkVisibility()) root.focus();
}

function toggle() {
  if (!clip || phase === 'loading') return;
  tapped = true;
  if (clip.video) youtubeTapped = true;
  if (phase === 'playing') {
    player?.pause();
    enter('paused');
  } else if (!player) void load();
  else {
    // YouTube takes a moment to start again, too.
    const resume = phase === 'paused';
    enter('loading');
    if (resume) player.resume();
    else player.play();
  }
}

/** What every event about the current clip says. */
const about = () => (data && clip
  ? { language: data.language, clip: clip.id, target: clip.lemma, level: clip.passages[passage].level } : {});

/** @param {0 | 1 | 2} grade */
function grade(grade) {
  if (!data || !clip || rate.hidden) return;
  learn({ about: topics, score: SCORES[grade], data: { kind: 'gist', ...about(), grade, plays, revealed } });
  if (GRADES[grade] === 'understood' && plays === 1 && !revealed) {
    const words = [...new Set(clip.passages[passage].words)];
    if (words.length) learn({ about: words.map(word => `${wordNamespace(/** @type {Clips} */ (data))}:${word}`), score: 1 });
  }
  next();
}

function skip() {
  if (!clip || nextButton.hidden) return;
  // A clip that could not play has not been judged.
  if (phase === 'problem') broken.add(clip.id);
  else learn({ about: topics, data: { kind: 'skip', ...about() } });
  next();
}

function remove() {
  if (!clip || removeButton.hidden) return;
  learn({ about: topics, data: { kind: 'trash', ...about() } });
  showSettings();
  next();
}

function reveal() {
  if (!clip || rate.hidden) return;
  captioned = !captioned;
  revealed = true;
  enter(phase);
}

function showSettings() {
  youtubeInput.checked = youtube();
  const count = new Set(reviews().filter(review => review.grade === 'trashed').map(review => review.clip)).size;
  restoreButton.hidden = !count;
  restoreButton.textContent = t('settings.restore', { count });
}

middle.addEventListener('click', toggle);
nextButton.addEventListener('click', skip);
removeButton.addEventListener('click', remove);
revealButton.addEventListener('click', reveal);
for (const button of rate.querySelectorAll('[data-grade]')) {
  button.addEventListener('click', () => grade(/** @type {0 | 1 | 2} */ (Number(/** @type {HTMLElement} */ (button).dataset.grade))));
}
youtubeInput.addEventListener('change', () => {
  state.set('youtube', youtubeInput.checked);
  if (!clip || (!youtubeInput.checked && clip.video)) next();
});
restoreButton.addEventListener('click', () => {
  if (!data) return;
  learn({ about: topics, data: { kind: 'restore', language: data.language } });
  showSettings();
  if (!clip) next();
});
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  const key = event.key.toLowerCase();
  // Space on a focused button presses that button.
  if (key === ' ' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    toggle();
  } else if (key === 'r' && phase === 'ended') toggle();
  else if (key === 'c') reveal();
  else if (key === 'n') skip();
  else if (['1', '2', '3'].includes(key)) grade(/** @type {0 | 1 | 2} */ (3 - Number(key)));
});
