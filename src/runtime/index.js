// The `theadoc` module every view can import. It is bundled into the view, so
// a view stays one self-contained HTML file.
export {
  history, historyReady, learn, query, state, topics,
} from './view.js';
export { normalizeRef } from '../shared/signals.mjs';
export { fromIso3, languages, locale, localize, negotiate, preferredOf, t, toIso3 } from '../lib/i18n/index.mjs';
/** @typedef {import('./view.js').LearningEvent} LearningEvent */
/** @typedef {import('./view.js').SignalSummary} SignalSummary */
/** @typedef {import('./view.js').About} About */
export { datasetPicker, slot } from './datasets.js';
export { datasetSession, loadProblem } from './session.js';

/**
 * @typedef {import('./session.js').ScopedState} ScopedState
 * @typedef {import('./session.js').SessionStatus} SessionStatus
 */
/** @typedef {import('./pack.js').Pack} Pack */
/** @typedef {import('./datasets.js').DatasetSlot} DatasetSlot */
export { settingsPanel } from './settings-drawer.js';
export { datasetSetup } from './activity-controls.js';
export { illustratedChoice } from './illustrated-choice.js';
export { datasetChoice } from './choice-drawings.js';
