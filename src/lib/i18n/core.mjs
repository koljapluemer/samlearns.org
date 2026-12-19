// The site's i18n: which language to show, and messages in Unicode
// MessageFormat 2 looked up by key. The build, the site's scripts and the view
// runtime all go through `translator`. See doc/i18n.md.
import { MessageFormat } from 'messageformat';

/**
 * The first preferred language that is available: an exact match, else one
 * with the same primary subtag (`de-AT` finds `de`). Undefined when none is.
 * @param {readonly (string | null | undefined)[]} preferred most wanted first
 * @param {readonly string[]} available
 */
export function preferredOf(preferred, available) {
  const primary = (/** @type {string} */ tag) => tag.toLowerCase().split('-')[0];
  for (const wanted of preferred) {
    if (!wanted) continue;
    const match = available.find(tag => tag.toLowerCase() === wanted.toLowerCase())
      ?? available.find(tag => primary(tag) === primary(wanted));
    if (match) return match;
  }
  return undefined;
}

/**
 * The language to show: the first preferred one that is available, else the fallback.
 * @param {readonly (string | null | undefined)[]} preferred most wanted first
 * @param {readonly string[]} available @param {string} [fallback]
 */
export const negotiate = (preferred, available, fallback = 'en') => preferredOf(preferred, available) ?? fallback;

/**
 * @typedef {Record<string, Record<string, string>>} Catalogs messages by locale, then key
 * @typedef {{ type: string, value?: unknown, kind?: string, name?: string }} Part
 * @typedef {((key: string, args?: Record<string, unknown>) => string) & {
 *   locale: string,
 *   has: (key: string) => boolean,
 *   parts: (key: string, args?: Record<string, unknown>) => Part[],
 * }} Translator
 */

/** What marks a message in the pseudo language. */
export const MARK = ['⟦', '⟧'];

/**
 * `t(key, args)` for one locale. A key missing there is taken from the
 * locale's primary language, then from English. An unknown key throws when
 * `strict` (the build), and is returned as it is otherwise (the browser).
 * `mark` brackets every result, for the pseudo language of the tests.
 * @param {string} locale @param {Catalogs} catalogs
 * @param {{ strict?: boolean, mark?: boolean }} [options]
 * @returns {Translator}
 */
export function translator(locale, catalogs, { strict = false, mark = false } = {}) {
  const chain = [...new Set([locale, locale.split('-')[0], 'en'])].filter(tag => catalogs[tag]);
  /** @type {Map<string, MessageFormat | undefined>} */
  const formats = new Map();
  /** @param {string} key */
  function format(key) {
    if (!formats.has(key)) {
      const from = chain.find(tag => Object.hasOwn(catalogs[tag], key));
      // Isolation marks would end up in attributes and comparisons; the site's text runs one way.
      formats.set(key, from === undefined ? undefined
        : new MessageFormat(from, catalogs[from][key], { bidiIsolation: 'none' }));
    }
    const found = formats.get(key);
    if (!found && strict) throw new Error(`No message ${key}`);
    return found;
  }
  /** @param {unknown} error */
  const onError = error => {
    if (strict) throw error;
    console.warn(error);
  };
  const t = /** @type {Translator} */ ((key, args) => {
    const text = format(key)?.format(args, onError) ?? key;
    return mark ? MARK[0] + text + MARK[1] : text;
  });
  t.locale = locale;
  t.has = key => format(key) !== undefined;
  t.parts = (key, args) => {
    const parts = /** @type {Part[]} */ (format(key)?.formatToParts(args, onError) ?? [{ type: 'text', value: key }]);
    return mark ? [{ type: 'text', value: MARK[0] }, ...parts, { type: 'text', value: MARK[1] }] : parts;
  };
  return t;
}
