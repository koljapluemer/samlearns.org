// The learner's data, kept in this browser's IndexedDB: their learning events,
// and when they last opened each view. Nothing leaves the device.
import { isLearningEvent } from './signals.mjs';

/** One object store in its own database. @param {string} name @param {string} storeName @param {string} keyPath */
function database(name, storeName, keyPath) {
  /** @type {Promise<IDBDatabase> | undefined} */
  let opening;
  const open = () => opening ??= /** @type {Promise<IDBDatabase>} */ (new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  })).catch(error => {
    opening = undefined;
    throw error;
  });
  /**
   * Runs `work` in one transaction and gives its request's result once the transaction is complete.
   * @param {IDBTransactionMode} mode @param {(store: IDBObjectStore) => IDBRequest | void} work @returns {Promise<any>}
   */
  return async (mode, work) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = work(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  };
}

const events = database('theadoc-learning-events', 'events', 'id');
const opened = database('theadoc-opened', 'views', 'view');
const KEEP_OPENED = 100;

/** @returns {Promise<import('./signals.mjs').LearningEvent[]>} */
export const readEvents = async () => (await events('readonly', store => store.getAll())).filter(isLearningEvent);

/** Learning events are written once and never changed. @param {import('./signals.mjs').LearningEvent} event */
export const saveEvent = event => events('readwrite', store => store.add(event)).catch(error => {
  if (error?.name !== 'ConstraintError') throw error; // already saved
});

/** @returns {Promise<{ view: string, at: number }[]>} newest first */
export const readOpened = async () => (await opened('readonly', store => store.getAll()))
  .sort((/** @type {{ at: number }} */ a, /** @type {{ at: number }} */ b) => b.at - a.at);

/** Records that a view was opened, for the front page's recent row, and drops all but the newest records. @param {string} view @param {number} at */
export const markOpened = (view, at) => opened('readwrite', store => {
  store.put({ view, at });
  const all = store.getAll();
  all.onsuccess = () => {
    for (const { view: old } of all.result.sort((a, b) => b.at - a.at).slice(KEEP_OPENED)) store.delete(old);
  };
});
