// Links that open a view with the learner's choices, such as
// `history-map/#lesson=hanse` or `tatoeba-reading/#target=tatoeba-vie`.

/** A slot name or dataset id that may appear in a link. */
export const LINK_KEY = /^[a-z0-9][a-z0-9-]{0,79}$/u;

/**
 * The fragment `hash` with one dataset slot set to `id`. Other entries, such as
 * `daily` or other slots, stay as they are.
 * @param {string} hash a fragment such as `#daily&lesson=hanse`, or ''
 * @param {string} name @param {string} id
 */
export function withSelection(hash, name, id) {
  const params = new URLSearchParams(hash.replace(/^#/u, ''));
  params.set(name, id);
  // A flag without a value, such as `daily`, stays bare rather than `daily=`.
  return '#' + params.toString().replace(/=(?=&|$)/gu, '');
}
