// A view's language and messages, imported as `theadoc/i18n` by shared
// libraries and re-exported by the `theadoc` runtime. The build puts the
// messages of the runtime and of the view (its `messages/<locale>.yml`) into
// the view's context, so a view.html holds every language it has.
import { negotiate, translator } from './core.mjs';

export { negotiate, preferredOf } from './core.mjs';
export { fromIso3, toIso3 } from './locales.mjs';

/** The key the site keeps the learner's chosen language under. */
export const LOCALE_KEY = 'theadoc-locale';

const page = globalThis.document;
/** @type {{ locales?: string[], messages?: import('./core.mjs').Catalogs, pseudo?: boolean }} */
const context = JSON.parse(page?.getElementById('theadoc-view')?.textContent ?? '{}');

function chosen() {
  try {
    return globalThis.localStorage?.getItem(LOCALE_KEY);
  } catch {
    return null;
  }
}

/**
 * The languages the learner wants, most wanted first: the page's (`?lang=`,
 * given by the site's page around the view), the one chosen on the site, then
 * the browser's. Use it to choose content, such as the language of translations.
 * @type {string[]}
 */
export const languages = [
  page ? new URLSearchParams(page.location.search).get('lang') : null, chosen(), ...(globalThis.navigator?.languages ?? []),
].filter(tag => typeof tag === 'string' && tag !== '').map(String);

const pseudo = context.pseudo === true && languages[0] === 'en-XA';

/** The language of the view's text: the most wanted one the view has, else English. */
export const locale = negotiate(languages, context.locales ?? ['en']);

/** `t('key', { name })` in the view's language, falling back to English. */
export const t = translator(locale, context.messages ?? {}, { mark: pseudo });

/**
 * Fills markup from messages: `data-i18n="key"` sets an element's text, and
 * `data-i18n-attr="aria-label:key title:other"` its attributes.
 * @param {ParentNode} [root]
 */
export function localize(root = page) {
  for (const node of root.querySelectorAll('[data-i18n]')) node.textContent = t(/** @type {HTMLElement} */ (node).dataset.i18n ?? '');
  for (const node of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of (/** @type {HTMLElement} */ (node).dataset.i18nAttr ?? '').trim().split(/\s+/)) {
      const [name, key] = pair.split(':');
      if (name && key) node.setAttribute(name, t(key));
    }
  }
}

if (page) page.documentElement.lang = pseudo ? 'en' : locale;
