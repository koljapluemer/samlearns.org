/**
 * @typedef {{
 *   id: string, title: string, kind: string, hash: string, source: string, sourceUrl?: string,
 *   name?: string, language?: string, drawing?: string,
 *   learners?: string[], license: string, licenseUrl?: string, notice?: string, inline?: string, sources: string[],
 * }} DatasetOption
 * @typedef {{ label: string, kind: string, options: DatasetOption[] }} SlotContext
 * @typedef {{
 *   slug: string, tags: string[], datasets: Record<string, SlotContext>,
 * }} ViewContext
 */

import { MAX_REFS, learningEvent, report, summarize } from '../shared/signals.mjs';
import { withSelection } from '../shared/link.mjs';
import { readEvents, saveEvent } from '../shared/storage.mjs';

/** What the build tells the view about itself. @type {ViewContext} */
export const context = JSON.parse(/** @type {HTMLElement} */ (document.getElementById('theadoc-view')).textContent ?? '');

const embedded = window.parent !== window;

/** @param {Record<string, unknown>} message */
function post(message) {
  if (embedded) window.parent.postMessage(message, '*');
}

function uuid() {
  if (globalThis.isSecureContext && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// State: small per-view preferences, one JSON object per view in localStorage.
// Where storage is blocked, as in a sandboxed embed, they last for the visit.
// The key's `["guest"]` dates from when there were accounts; it keeps saved preferences.
const stateKey = `vizint-view-state/["guest"]/${context.slug}`;

/** @returns {Record<string, any>} */
function storedState() {
  try {
    return JSON.parse(localStorage.getItem(stateKey) ?? '{}');
  } catch {
    return {};
  }
}

/** @param {Record<string, unknown>} changes */
function storeState(changes) {
  try {
    // Read again: another tab may have written since.
    localStorage.setItem(stateKey, JSON.stringify({ ...storedState(), ...changes }));
  } catch {
    // Storage can be full or blocked; memory still holds the value.
  }
}

/**
 * Until 2026-12-16 a view opened without the site kept its data apart, under
 * `vizint/<slug>/<key>`. Moves the preferences over; gives the learning events.
 * @returns {{ events: LearningEvent[], done: () => void }}
 */
function adoptStandalone() {
  const prefix = `vizint/${context.slug}/`;
  try {
    const keys = Object.keys(localStorage).filter(key => key.startsWith(prefix));
    const { events = [], ...preferences } = Object.fromEntries(
      keys.map(key => [key.slice(prefix.length), JSON.parse(localStorage.getItem(key) ?? 'null')]));
    if (Object.keys(preferences).length) {
      localStorage.setItem(stateKey, JSON.stringify({ ...preferences, ...storedState() }));
      for (const key of keys) if (key !== prefix + 'events') localStorage.removeItem(key);
    }
    return { events, done: () => localStorage.removeItem(prefix + 'events') };
  } catch {
    return { events: [], done: () => {} };
  }
}
const adopted = adoptStandalone();

/** @type {Map<string, any>} */
const preferences = new Map(Object.entries(storedState()));

export const state = {
  /** @param {string} key @returns {any} */
  get: key => preferences.get(key),
  /** @param {string} key @param {unknown} value */
  set(key, value) {
    preferences.set(key, value);
    storeState({ [key]: value });
  },
};

/**
 * Puts a dataset the learner chose into the address bar, as in
 * `#lesson=hanse`, so a copied link opens the view with it. A hosted view asks
 * the host, whose address the learner sees; a standalone view sets its own.
 * @param {string} name @param {string} id
 */
export function linkSelection(name, id) {
  if (embedded) {
    post({ type: 'selection', name, id });
    return;
  }
  try {
    window.history.replaceState(window.history.state, '', withSelection(location.hash, name, id));
  } catch {
    // Some file:// pages refuse; the view works the same without the link.
  }
}

// Learning events: everything the learner does, as theadoc-core learning
// events in the browser's IndexedDB. A view replays its own; other views read
// them as hints through `query`. See doc/signals.md.

/**
 * @typedef {string | { ref: string, label?: string }} About
 * @typedef {import('../shared/signals.mjs').LearningEvent} LearningEvent
 * @typedef {import('../shared/signals.mjs').Summary} SignalSummary
 */

/** This view's source in the events it records. */
const source = `theadoc/${context.slug}`;

/** @type {Map<string, LearningEvent>} */
const events = new Map();
/** Events not stored yet, oldest first. @type {LearningEvent[]} */
const unsaved = [];
let saving = false;

/** Stores what is waiting. What fails stays for the next event, or the host's Retry. */
async function save() {
  if (saving) return;
  saving = true;
  try {
    while (unsaved.length) {
      await saveEvent(unsaved[0]);
      unsaved.shift();
    }
    post({ type: 'storage', problem: null });
  } catch {
    post({ type: 'storage', problem: 'save' });
  } finally {
    saving = false;
  }
}

const loaded = (async () => {
  try {
    for (const event of adopted.events) await saveEvent(event);
    adopted.done();
    for (const event of await readEvents()) if (event.source === source) events.set(event.id, event);
  } catch {
    for (const event of adopted.events) events.set(event.id, event);
    post({ type: 'storage', problem: 'load' });
  }
})();

/** Resolves once `history` holds the earlier visits' events, or they cannot be read. */
export const historyReady = () => loaded;

/** The view's own events, oldest first. @returns {LearningEvent[]} */
export function history() {
  return [...events.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** The view's own topics, from its manifest tags. */
export const topics = context.tags.map(tag => ({ ref: `topic:${tag}`, label: tag }));

/** @type {Map<string, number>} */
const lastPlay = new Map();
const PLAY_GAP = 30_000;

/**
 * Records what the learner did. `about` defaults to the view's topics. Give a
 * `score` when the work was assessed: -1 or 1 for wrong or right, or -2, -1, 1,
 * 2 (again, hard, good, easy) when the view tells more. Leave it out for
 * playing around or reading. `data` holds details only this view reads back.
 * Repeats about the same things within half a minute with neither score nor
 * data are dropped, so a view may call this on every drag. One event holds up
 * to 32 refs; more, without `data`, are recorded as several. Returns the (first)
 * event, or undefined when it was malformed or dropped.
 * @param {{ about?: About[], score?: -2 | -1 | 1 | 2, data?: Record<string, unknown> }} [options]
 * @returns {LearningEvent | undefined}
 */
export function learn({ about = topics, score, data } = {}) {
  if (about.length > MAX_REFS && data === undefined) {
    const first = learn({ about: about.slice(0, MAX_REFS), score });
    const rest = learn({ about: about.slice(MAX_REFS), score });
    return first ?? rest;
  }
  const reported = report({ about, score, data });
  if (!reported) {
    console.warn('learn: ignored a malformed event', { about, score, data });
    return undefined;
  }
  const now = Date.now();
  if (score === undefined && data === undefined) {
    const key = reported.about.map(item => item.ref).join('\n');
    if (now - (lastPlay.get(key) ?? -Infinity) < PLAY_GAP) return undefined;
    lastPlay.set(key, now);
  }
  const event = learningEvent(reported, source, now, uuid());
  events.set(event.id, event);
  unsaved.push(event);
  void save();
  return event;
}

// The site's host. Its notices (a failed save) float over the view's bottom
// edge; it says how far up they reach, and views may lift their controls by
// var(--theadoc-notice-clearance). Its Retry button asks for another save.
addEventListener('message', ({ source, data }) => {
  if (!embedded || source !== parent) return;
  if (data?.type === 'save') void save();
  if (data?.type === 'insets') {
    const bottom = Number(data.bottom);
    const px = Number.isFinite(bottom) ? Math.min(Math.max(bottom, 0), innerHeight / 2) : 0;
    document.documentElement.style.setProperty('--theadoc-notice-clearance', `${px}px`);
  }
});

post({ type: 'hello' });

/**
 * Signals from other views (and this one with `own`), decayed by age and
 * summed per ref, most effort first. Empty where storage is blocked: use the
 * results only to rank or highlight, never to decide what is correct.
 * @param {{ ns?: string | string[], refs?: string[], own?: boolean, limit?: number }} [options]
 * @returns {Promise<SignalSummary[]>}
 */
export async function query({ ns, refs, own = false, limit = 50 } = {}) {
  const others = (await readEvents().catch(() => [])).filter(event => event.source !== source);
  return summarize(own ? [...others, ...events.values()] : others, { ns, refs, limit });
}
