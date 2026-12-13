// The installable app: a web manifest and a service worker that keeps the
// app shell (home, search and the scripts they load) usable offline. The learner's
// data already lives in IndexedDB; the worker only has to serve the pages.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const shellPages = ['./', 'learn/'];

/** @param {URL} output */
export async function writePwa(output) {
  await writeFile(new URL('manifest.webmanifest', output), JSON.stringify({
    name: 'samlearns.org',
    short_name: 'samlearns',
    description: 'Interactive visualizations and practice.',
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
  const shell = [...shellPages, 'site.css', 'manifest.webmanifest', ...top].sort();

  const hash = createHash('sha256');
  for (const path of top) hash.update(path).update(await readFile(new URL(path, output)));
  const version = hash.digest('hex').slice(0, 12);

  const worker = (await readFile(new URL('../src/sw.js', import.meta.url), 'utf8'))
    .replace('__VERSION__', version).replace('__SHELL__', JSON.stringify(shell));
  await writeFile(new URL('sw.js', output), worker);
}
