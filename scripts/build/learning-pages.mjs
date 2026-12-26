import { mkdir, writeFile } from 'node:fs/promises';
import { escapeHTML } from '../../src/shared/card.mjs';

const linkTo = (path, label) => `<a class="link  link-primary" href="${path}">${escapeHTML(label)}</a>`;

/**
 * A language's search page and the index it and the header search read.
 * Paths in the index are relative to the language's front page, previews to
 * the site's root.
 */
export async function writeLearningPages({ folder, site, page, entries, siteImage }) {
  const { t } = site;
  const searchItems = entries.map(({ slug, title, description, tags = [], preview }) => ({
    label: title, description, tags: [...new Set([...tags, ...tags.map(site.tag)])],
    path: `${slug}/`, preview: preview ? `${slug}/preview.png` : undefined,
  }));
  const searchPath = new URL('learn/', folder);
  await mkdir(searchPath, { recursive: true });
  await writeFile(new URL('index.html', searchPath), page(site, {
    title: `${t('learn.title')} | samlearns.org`, search: false,
    body: `
    <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">${escapeHTML(t('learn.title'))}</h1>
    <form id="learning-search" role="search" class="mt-6 flex flex-wrap items-end gap-3">
      <label class="grid min-w-0 flex-1 gap-1 font-medium">
        ${escapeHTML(t('search.submit'))}
        <input class="input w-full" type="search" name="q" placeholder="${escapeHTML(t('learn.placeholder'))}">
      </label>
      <button class="btn btn-primary" type="submit">${escapeHTML(t('search.submit'))}</button>
    </form>
    <p id="search-status" class="mt-4 text-sm" role="status"></p>
    <p id="search-browse" class="mt-2">${linkTo(site.base, t('learn.browse'))}</p>
    <noscript><p class="mt-2">${escapeHTML(t('learn.noscript'))}</p></noscript>
    <ul id="search-results" class="mt-3 space-y-2"></ul>`,
    script: `<script type="module" src="${site.root}search.mjs"></script>`,
    meta: { description: t('learn.description'), ...siteImage(site) },
  }));

  await writeFile(new URL('search-index.json', searchPath), JSON.stringify(searchItems));
}
