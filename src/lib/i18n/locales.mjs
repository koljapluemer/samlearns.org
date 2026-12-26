// The languages of the site. English is the source: every message exists in
// it, and it stands in where another language has none.

export const sourceLocale = 'en';
export const locales = ['en', 'de'];

/** Built only for the tests (THEADOC_PSEUDO=1): English with every message bracketed. */
export const pseudoLocale = 'en-XA';

/** Each language's name in that language, for the switcher. @type {Record<string, string>} */
export const autonyms = { en: 'English', de: 'Deutsch', [pseudoLocale]: 'Pseudo' };

/** For link cards. @type {Record<string, string>} */
export const ogLocales = { en: 'en_US', de: 'de_DE' };

/** Where a locale's pages are: English at the root, German under `de/`. @param {string} locale */
export const localePath = locale => (locale === sourceLocale ? '' : `${locale.toLowerCase()}/`);

// Datasets name their language by ISO 639-3 (`meta.language`), pages by BCP 47.
/** @type {Record<string, string>} */
const iso3 = { en: 'eng', de: 'deu', it: 'ita', vi: 'vie', fr: 'fra', es: 'spa', tr: 'tur', ar: 'ara' };

/** `de-AT` → `deu`; undefined for a language not in the table. @param {string} tag */
export const toIso3 = tag => iso3[tag.toLowerCase().split('-')[0]];

/** `deu` → `de`; a code not in the table is returned as it is, which is valid BCP 47. @param {string} code */
export const fromIso3 = code => Object.keys(iso3).find(tag => iso3[tag] === code) ?? code;
