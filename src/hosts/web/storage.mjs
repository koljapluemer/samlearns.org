// The learner's data, kept in this browser's IndexedDB: their learning events
// and when they last opened each view. Nothing leaves the device.
// See src/hosts/README.md.
import { isLearningEvent } from './signals.mjs';
import * as events from './events-store.mjs';
import * as opened from './opened-store.mjs';

/** Learning events are written once and never changed. @param {import('./signals.mjs').LearningEvent} event */
export const saveEvent = event => events.saveEvent(event);

/** @returns {Promise<import('./signals.mjs').LearningEvent[]>} */
export const readEvents = async () => (await events.readEvents()).filter(isLearningEvent);

const KEEP_OPENED = 100;

/** Records that a view was opened, for the front page's recent row. @param {string} view @param {number} at */
export const markOpened = (view, at) => opened.markOpened(view, at, KEEP_OPENED);

/** @returns {Promise<{ view: string, at: number }[]>} newest first */
export const readOpened = async () => (await opened.readOpened()).sort((a, b) => b.at - a.at);
