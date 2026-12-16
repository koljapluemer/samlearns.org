import { activityFrame } from './activity-frame.mjs';
import { bundleActivity } from './activity-libraries.mjs';
import { datasetStore } from './datasets.mjs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { entries } from '../src/catalog.mjs';
import { validateInteractionMarkup } from '../src/view-interactions.mjs';
import { writeLearningPages } from './learning-pages.mjs';
import { loadHomeRows } from './home-rows.mjs';
import { cardHTML, escapeHTML } from '../src/shared/card.mjs';
import { tagTitle } from '../src/shared/tags.mjs';
import { relatedTags, relatedViews, tagIndex } from './tags.mjs';
import { hasSiteCard, homeRow, page, publicOrigin, siteCard, siteDescription, siteImage, viewPage } from './pages.mjs';
import { writePwa } from './pwa.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const output = new URL('dist/', root);
const lucide = import.meta.resolve('lucide-static/package.json');

const brandFiles = ['favicon.svg', 'favicon-180.png', 'favicon-192.png', 'favicon-512.png'];

await rm(output, { recursive: true, force: true });
await mkdir(output);
await cp(new URL('src/shared/', root), output, { recursive: true });
await cp(new URL('LICENSE', lucide), new URL('lucide-license.txt', output));
for (const file of brandFiles) await cp(new URL(`brand/out/${file}`, root), new URL(file, output));
if (hasSiteCard()) await cp(new URL(siteCard.source, root), new URL(siteCard.file, output));
await writeLearningPages({ output, page, entries, siteImage });

// Every pack is published once under its hash. Small ones also travel inside
// the views that use them, up to a per-view budget.
const inlineBudget = Number(process.env.VIZINT_INLINE_BUDGET ?? 1024 * 1024);
const packFiles = new Map();
async function publishPack(id) {
  if (!packFiles.has(id)) {
    packFiles.set(id, (async () => {
      const pack = await datasetStore.packDataset(id);
      const name = `${id}.${pack.hash.slice(0, 16)}.vzpk`;
      await mkdir(new URL('datasets/', output), { recursive: true });
      await writeFile(new URL(`datasets/${name}`, output), pack.bytes);
      return { ...pack, name };
    })());
  }
  return packFiles.get(id);
}

async function viewDatasets(entry) {
  const ids = [...new Set(Object.values(entry.datasets).flatMap(slot => slot.options))];
  const packs = new Map(await Promise.all(ids.map(async id => [id, await publishPack(id)])));
  const inline = new Set();
  let remaining = inlineBudget;
  for (const id of [...ids].sort((a, b) => packs.get(a).size - packs.get(b).size)) {
    if (packs.get(id).size > remaining) break;
    inline.add(id);
    remaining -= packs.get(id).size;
  }
  const option = id => {
    const { title, kind, source, sourceUrl, license, licenseUrl, notice, meta, drawing } = datasetStore.get(id);
    const { hash, name } = packs.get(id);
    return {
      id, title, kind, hash, source, sourceUrl, license, licenseUrl, notice,
      // For the choice card: see src/runtime/choice-drawings.js.
      name: meta?.name, language: meta?.language, drawing,
      // The languages it has translations into.
      learners: meta?.learners,
      inline: inline.has(id) ? `theadoc-pack-${hash}` : undefined,
      sources: [`../datasets/${name}`, ...(publicOrigin ? [new URL(`datasets/${name}`, publicOrigin).href] : [])],
    };
  };
  return {
    slots: Object.fromEntries(Object.entries(entry.datasets).map(([name, slot]) =>
      [name, { label: slot.label, kind: slot.kind, options: slot.options.map(option) }])),
    packs: [...inline].map(id => ({ id: `theadoc-pack-${packs.get(id).hash}`, base64: packs.get(id).bytes.toString('base64') })),
    remote: ids.some(id => !inline.has(id)),
  };
}

for (const entry of entries) {
  const { slug, title, description, source, sizing } = entry;
  const markup = await read(`src/views/${slug}/activity.html`);
  validateInteractionMarkup(entry, markup);
  const filename = fileURLToPath(new URL(`src/views/${slug}/activity.js`, root));
  const code = await bundleActivity({ filename, source: await readFile(filename, 'utf8'), libraries: entry.libraries ?? [] });
  const styles = await read(`src/views/${slug}/activity.css`);
  const common = await read('src/frame.css');
  const data = await viewDatasets(entry);
  const context = { slug, tags: entry.tags ?? [], datasets: data.slots };
  const connect = data.remote ? ["'self'", ...(publicOrigin ? [new URL(publicOrigin).origin] : [])] : [];
  const path = new URL(`${slug}/`, output);
  await mkdir(path, { recursive: true });
  await writeFile(new URL('view.html', path), activityFrame({
    title, common, sizing, styles, markup, code, media: entry.media,
    context, packs: data.packs, connect, images: entry.images === true, modelTextures: entry.modelTextures === true,
    embeds: entry.embeds ?? [],
  }));
  if (entry.preview) await cp(new URL(`src/views/${slug}/preview.png`, root), new URL('preview.png', path));
  if (entry.og) await cp(new URL(`src/views/${slug}/og.png`, root), new URL('og.png', path));
  await writeFile(new URL('index.html', path), viewPage(entry));
}

// The front page: rows of cards that scroll sideways. See src/home.yml.
const homeRows = loadHomeRows(entries, root);
// A page per tag: its views, then views that are probably related though they
// do not carry it, and the tags that go with it. See scripts/tags.mjs.
const tags = tagIndex(entries);
const gridCards = views => `<ul class="tag-grid mt-4">${views.map(({ slug, title, description, preview }) =>
  cardHTML({ path: `../../${slug}/`, title, description, preview: preview ? `../../${slug}/preview.png` : undefined })).join('')}</ul>`;
await mkdir(new URL('tags/', output), { recursive: true });
for (const tag of tags.values()) {
  const related = relatedViews(tags, entries, tag.key);
  const others = relatedTags(tags, tag.key);
  const count = `${tag.views.length} ${tag.views.length === 1 ? 'activity' : 'activities'}`;
  const description = `Interactive visualizations and practice on ${tag.name}: ${tag.views.map(view => view.title).join(', ')}.`;
  const folder = new URL(`tags/${tag.slug}/`, output);
  await mkdir(folder);
  await writeFile(new URL('index.html', folder), page(`${tagTitle(tag.name)} | samlearns.org`, '../../', `
    <p class="text-sm"><a class="link link-hover" href="../../">All activities</a></p>
    <h1 class="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">${escapeHTML(tagTitle(tag.name))}</h1>
    <p class="mt-2 text-base-content/75">${count}</p>
    ${gridCards(tag.views)}
    ${related.length ? `<section class="mt-12" aria-labelledby="related-views">
      <h2 id="related-views" class="text-xl font-semibold">Probably related</h2>
      <p class="text-sm text-base-content/75">Activities not tagged ${escapeHTML(tag.name)}, whose other tags are much like these.</p>
      ${gridCards(related)}
    </section>` : ''}
    ${others.length ? `<section class="mt-12" aria-labelledby="related-tags">
      <h2 id="related-tags" class="text-xl font-semibold">Goes with</h2>
      <ul class="mt-3 flex flex-wrap gap-2">${others.map(({ tag: other, shared }) =>
        `<li><a class="badge badge-outline h-8 hover:border-base-content" href="../${other.slug}/">${escapeHTML(other.name)} <span class="text-base-content/60">${shared}</span></a></li>`).join('')}</ul>
    </section>` : ''}`, '', { description, path: `tags/${tag.slug}/`, ...siteImage() }, 'max-w-7xl'));
}

await writeFile(new URL('index.html', output), page('samlearns.org', '', `
  <h1 class="sr-only">samlearns.org: interactive visualizations and practice</h1>
  <div class="grid gap-10">${homeRows.map(homeRow).join('')}</div>`,
  '<script type="module" src="./home.mjs"></script>', {
  description: siteDescription, path: '', ...siteImage(),
  jsonLD: url => ({
    '@type': 'WebSite', name: 'samlearns.org', url, description: siteDescription,
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${new URL('learn/', url).href}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  }),
}, 'max-w-7xl'));

// Crawlers: everything may be crawled; frames carry noindex
// themselves. The sitemap needs absolute URLs.
const sitemapPaths = ['', 'learn/', ...entries.map(({ slug }) => `${slug}/`), ...[...tags.values()].map(({ slug }) => `tags/${slug}/`)];
await writeFile(new URL('robots.txt', output), `User-agent: *\nAllow: /\n${publicOrigin ? `\nSitemap: ${new URL('sitemap.xml', publicOrigin).href}\n` : ''}`);
if (publicOrigin) {
  await writeFile(new URL('sitemap.xml', output), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapPaths.map(path => `  <url><loc>${escapeHTML(new URL(path, publicOrigin).href)}</loc></url>`).join('\n')}
</urlset>
`);
}

await writePwa(output);

console.log(`Built ${entries.length} views and ${tags.size} tag pages.`);
