// The build's side of i18n: reads the message files and gives each language
// its translator, tag labels and view texts. See doc/i18n.md.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { parse } from 'yaml';
import { translator, MARK } from '../../src/lib/i18n/core.mjs';
import { locales, pseudoLocale, sourceLocale } from '../../src/lib/i18n/locales.mjs';
import { tagKey, tagTitle } from '../../src/shared/tags.mjs';

const root = new URL('../../', import.meta.url);

/** The languages to build pages for; the pseudo language only for the tests. */
export const buildLocales = process.env.THEADOC_PSEUDO === '1' ? [...locales, pseudoLocale] : locales;

/** One message file: a flat mapping of key to MessageFormat 2 source. @param {URL} file */
export function readMessages(file) {
  const data = parse(readFileSync(file, 'utf8')) ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) throw new Error(`${file.pathname}: expected a mapping of keys to messages`);
  for (const [key, value] of Object.entries(data)) {
    if (typeof value !== 'string') throw new Error(`${file.pathname}: ${key} is not text`);
  }
  return /** @type {Record<string, string>} */ (data);
}

/**
 * The catalogs named `<name>.<locale>.yml` in a folder, by locale.
 * @param {URL} folder @param {string} [name] without it, files named `<locale>.yml`
 * @returns {import('../../src/lib/i18n/core.mjs').Catalogs}
 */
export function readCatalogs(folder, name) {
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return {};
  const pattern = name ? new RegExp(`^${name}\\.([A-Za-z-]+)\\.yml$`) : /^([A-Za-z-]+)\.yml$/;
  return Object.fromEntries(readdirSync(folder).map(file => [pattern.exec(file)?.[1], file])
    .filter(([locale]) => locale).map(([locale, file]) => [locale, readMessages(new URL(file, folder))]));
}

const messageFolder = new URL('src/i18n/messages/', root);
export const siteCatalogs = readCatalogs(messageFolder, 'site');
export const runtimeCatalogs = readCatalogs(messageFolder, 'runtime');

/** `t` for the site's pages in one language. A missing key fails the build. @param {string} locale */
export const siteTranslator = locale => translator(locale, siteCatalogs, { strict: true, mark: locale === pseudoLocale });

/**
 * A view's own messages by locale (`src/views/<slug>/messages/<locale>.yml`),
 * or undefined for a view that is not localized.
 * @param {string} slug
 */
export function viewCatalogs(slug) {
  const catalogs = readCatalogs(new URL(`src/views/${slug}/messages/`, root));
  if (!Object.keys(catalogs).length) return undefined;
  if (!catalogs[sourceLocale]) throw new Error(`${slug}: messages/${sourceLocale}.yml is missing`);
  for (const [locale, messages] of Object.entries(catalogs)) {
    const taken = Object.keys(messages).find(key => /^(runtime|daily)\./.test(key));
    if (taken) throw new Error(`${slug}: messages/${locale}.yml may not define ${taken}; that name belongs to the runtime`);
  }
  return catalogs;
}

/**
 * What goes into a view's context: the languages it has, and the runtime's
 * and its own messages in each. A view without messages is English only.
 * @param {string} slug
 */
export function viewI18n(slug) {
  const own = viewCatalogs(slug) ?? { [sourceLocale]: {} };
  const messages = Object.fromEntries(Object.entries(own).map(([locale, catalog]) =>
    [locale, { ...runtimeCatalogs[locale], ...catalog }]));
  return { locales: Object.keys(own), messages, ...(buildLocales.includes(pseudoLocale) ? { pseudo: true } : {}) };
}

/** @type {Map<string, Map<string, string>>} */
const tagFiles = new Map();
/**
 * A tag's name in a language, as written in `src/i18n/tags.<locale>.yml`; the
 * tag itself where it has none.
 * @param {string} locale @returns {(tag: string) => string}
 */
export function tagLabels(locale) {
  const language = locale.split('-')[0];
  if (!tagFiles.has(language)) {
    const file = new URL(`src/i18n/tags.${language}.yml`, root);
    const data = statSync(file, { throwIfNoEntry: false }) ? parse(readFileSync(file, 'utf8')) ?? {} : {};
    tagFiles.set(language, new Map(Object.entries(data).map(([tag, label]) => [tagKey(tag), String(label)])));
  }
  const labels = /** @type {Map<string, string>} */ (tagFiles.get(language));
  const mark = locale === pseudoLocale;
  return tag => {
    const label = labels.get(tagKey(tag)) ?? tag;
    return mark ? MARK[0] + label + MARK[1] : label;
  };
}

/** A tag as a heading in a language. @param {string} locale */
export const tagHeadings = locale => {
  const label = tagLabels(locale);
  return (/** @type {string} */ tag) => (locale === pseudoLocale ? label(tagTitle(tag)) : tagTitle(label(tag)));
};

/**
 * A catalog entry with its title, description and source in a language, from
 * the manifest's `translations`; each falls back to the English one.
 * @template {{ title: string, description: string, source?: string, translations?: Record<string, Record<string, string>> }} E
 * @param {E} entry @param {string} locale @returns {E}
 */
export function localized(entry, locale) {
  const own = entry.translations?.[locale] ?? entry.translations?.[locale.split('-')[0]] ?? {};
  const mark = locale === pseudoLocale ? (/** @type {string | undefined} */ text) => text && MARK[0] + text + MARK[1] : (/** @type {string | undefined} */ text) => text;
  return { ...entry, title: mark(own.title ?? entry.title), description: mark(own.description ?? entry.description), source: mark(own.source ?? entry.source) };
}
