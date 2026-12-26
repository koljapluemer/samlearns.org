// The installable app: a web manifest and a service worker that keeps the
// app shell (home, search and the scripts they load) usable offline. The learner's
// data already lives in IndexedDB; the worker only has to serve the pages.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { localePath, locales } from '../../src/lib/i18n/locales.mjs';
import { siteTranslator } from './i18n.mjs';

// Home and search in every language; `./` is the front page.
const shellPages = locales.flatMap(locale => [localePath(locale) || './', `${localePath(locale)}learn/`]);

/** @param {URL} output */
export async function writePwa(output) {
  // One manifest for the whole site, in English.
  const t = siteTranslator('en');
  await writeFile(new URL('manifest.webmanifest', output), JSON.stringify({
    name: 'samlearns.org',
    short_name: 'samlearns',
    description: t('site.shortDescription'),
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: 'favicon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'favicon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }, null, 2));

  // Top-level scripts; view folders and datasets are cached
  // as they are visited instead.
  const top = (await readdir(output, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name !== 'sw.js' && /\.(mjs|js|svg|png)$/u.test(entry.name)).map(entry => entry.name);
  const messages = locales.map(locale => `i18n/site.${locale}.mjs`);
  const shell = [...shellPages, 'site.css', 'manifest.webmanifest', ...top, ...messages].sort();

  const hash = createHash('sha256');
  for (const path of [...top, ...messages]) hash.update(path).update(await readFile(new URL(path, output)));
  const version = hash.digest('hex').slice(0, 12);

  const worker = (await readFile(new URL('../../src/sw.js', import.meta.url), 'utf8'))
    .replace('__VERSION__', version).replace('__SHELL__', JSON.stringify(shell));
  await writeFile(new URL('sw.js', output), worker);
}
