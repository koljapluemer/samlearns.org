import { activityFrame, connectOrigins } from './activity-frame.mjs';
import { bundleActivity, libraryStyles } from './activity-libraries.mjs';
import { datasetStore } from './datasets.mjs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { entries } from './catalog.mjs';
import { validateInteractionMarkup } from './view-interactions.mjs';
import { writeLearningPages } from './learning-pages.mjs';
import { loadHomeRows } from './home-rows.mjs';
import { cardHTML, escapeHTML } from '../../src/shared/card.mjs';
import { relatedTags, relatedViews, tagIndex } from './tags.mjs';
import { hasSiteCard, homeRow, page, pageContext, publicOrigin, siteCard, siteImage, viewCard, viewPage } from './pages.mjs';
import { build as bundle } from 'esbuild';
import { buildLocales, localized, siteCatalogs, viewI18n } from './i18n.mjs';
import { localePath, locales, pseudoLocale, sourceLocale } from '../../src/lib/i18n/locales.mjs';
import { writePwa } from './pwa.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const output = new URL('dist/', root);
const lucide = import.meta.resolve('lucide-static/package.json');

const brandFiles = ['favicon.svg', 'favicon-180.png', 'favicon-192.png', 'favicon-512.png'];

await rm(output, { recursive: true, force: true });
await mkdir(output);
await cp(new URL('src/shared/', root), output, { recursive: true, filter: source => !source.endsWith('.test.mjs') });
await cp(new URL('LICENSE', lucide), new URL('lucide-license.txt', output));
for (const file of brandFiles) await cp(new URL(`brand/out/${file}`, root), new URL(file, output));
if (hasSiteCard()) await cp(new URL(siteCard.source, root), new URL(siteCard.file, output));

// The site's scripts get `t` from i18n.mjs, which loads the page language's
// messages; English goes along as the fallback. See src/i18n/client.mjs.
await bundle({
  entryPoints: [fileURLToPath(new URL('src/i18n/client.mjs', root))], outfile: fileURLToPath(new URL('i18n.mjs', output)),
  bundle: true, format: 'esm', target: 'es2022', minify: true, legalComments: 'inline', logLevel: 'silent',
});
await mkdir(new URL('i18n/', output));
for (const locale of buildLocales) {
  const catalogs = Object.fromEntries([...new Set([locale, sourceLocale])].filter(tag => siteCatalogs[tag]).map(tag => [tag, siteCatalogs[tag]]));
  await writeFile(new URL(`i18n/site.${locale}.mjs`, output),
    `export default ${JSON.stringify(catalogs)};\nexport const mark = ${locale === pseudoLocale};\n`);
}

// Every pack is published once under its hash. Small ones also travel inside
// the views that use them, up to a per-view budget.
const inlineBudget = Number(process.env.THEADOC_INLINE_BUDGET ?? 1024 * 1024);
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
  // A slot can keep its packs out, such as recordings that few visitors need at once.
  const separate = new Set(Object.values(entry.datasets).filter(slot => !slot.inline).flatMap(slot => slot.options));
  let remaining = inlineBudget;
  for (const id of ids.filter(id => !separate.has(id)).sort((a, b) => packs.get(a).size - packs.get(b).size)) {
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
  const brought = await libraryStyles(entry.libraries);
  const styles = brought + await read(`src/views/${slug}/activity.css`);
  const common = await read('src/frame.css');
  const data = await viewDatasets(entry);
  const context = { slug, tags: entry.tags ?? [], datasets: data.slots, ...viewI18n(slug) };
  entry.locales = context.locales;
  const connect = [
    ...(data.remote ? ["'self'", ...(publicOrigin ? [new URL(publicOrigin).origin] : [])] : []),
    ...(entry.connect ?? []).map(name => connectOrigins[name]),
  ];
  const path = new URL(`${slug}/`, output);
  await mkdir(path, { recursive: true });
  await writeFile(new URL('view.html', path), activityFrame({
    title, common, sizing, styles, markup, code, media: entry.media,
    context, packs: data.packs, connect, images: entry.images === true, fonts: Boolean(brought), modelTextures: entry.modelTextures === true,
    embeds: entry.embeds ?? [],
  }));
  if (entry.preview) await cp(new URL(`src/views/${slug}/preview.png`, root), new URL('preview.png', path));
  if (entry.og) await cp(new URL(`src/views/${slug}/og.png`, root), new URL('og.png', path));
}

// The pages, once per language: English at the root, the others in a folder
// each. Views, previews, datasets and scripts above are shared by all.
const tags = tagIndex(entries);
const sitemapPaths = [];
for (const locale of buildLocales) {
  const folder = new URL(localePath(locale), output);
  const views = entries.map(entry => localized(entry, locale));
  const site = path => pageContext(locale, path);
  const write = async (path, html) => {
    await mkdir(new URL(path, folder), { recursive: true });
    await writeFile(new URL(`${path}index.html`, folder), html);
    if (locales.includes(locale)) sitemapPaths.push(localePath(locale) + path);
  };

  for (const entry of views) await write(`${entry.slug}/`, viewPage(site(`${entry.slug}/`), entry));
  await writeLearningPages({ folder, site: site('learn/'), page, entries: views, siteImage });

  // The front page: rows of cards that scroll sideways. See src/home.yml.
  const home = site('');
  const { t } = home;
  await write('', page(home, {
    title: 'samlearns.org', width: 'max-w-7xl',
    body: `
  <h1 class="sr-only">${escapeHTML(t('home.heading'))}</h1>
  <div class="grid gap-10">${loadHomeRows(views, root).map((row, index) => homeRow(home, row, index)).join('')}</div>`,
    script: `<script type="module" src="${home.root}home.mjs"></script>`,
    meta: {
      description: t('site.description'), ...siteImage(home),
      jsonLD: url => ({
        '@type': 'WebSite', name: 'samlearns.org', url, description: t('site.description'), inLanguage: locale,
        potentialAction: {
          '@type': 'SearchAction',
          target: { '@type': 'EntryPoint', urlTemplate: `${new URL('learn/', url).href}?q={search_term_string}` },
          'query-input': 'required name=search_term_string',
        },
      }),
    },
  }));
  sitemapPaths.push(...(locales.includes(locale) ? [localePath(locale) + 'learn/'] : []));

  // A page per tag: its views, then views that are probably related though they
  // do not carry it, and the tags that go with it. See scripts/build/tags.mjs.
  const localTags = tagIndex(views);
  for (const tag of localTags.values()) {
    const page_ = site(`tags/${tag.slug}/`);
    const gridCards = list => `<ul class="tag-grid mt-4">${list.map(view => cardHTML(viewCard(page_, view))).join('')}</ul>`;
    const related = relatedViews(localTags, views, tag.key);
    const others = relatedTags(localTags, tag.key);
    const heading = page_.tagHeading(tag.name);
    await write(`tags/${tag.slug}/`, page(page_, {
      title: `${heading} | samlearns.org`, width: 'max-w-7xl',
      body: `
    <p class="text-sm"><a class="link link-hover" href="${page_.base}">${escapeHTML(t('view.all'))}</a></p>
    <h1 class="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">${escapeHTML(heading)}</h1>
    <p class="mt-2 text-base-content/75">${escapeHTML(t('tag.count', { count: tag.views.length }))}</p>
    ${gridCards(tag.views)}
    ${related.length ? `<section class="mt-12" aria-labelledby="related-views">
      <h2 id="related-views" class="text-xl font-semibold">${escapeHTML(t('tag.related'))}</h2>
      <p class="text-sm text-base-content/75">${escapeHTML(t('tag.relatedNote', { tag: page_.tag(tag.name) }))}</p>
      ${gridCards(related)}
    </section>` : ''}
    ${others.length ? `<section class="mt-12" aria-labelledby="related-tags">
      <h2 id="related-tags" class="text-xl font-semibold">${escapeHTML(t('tag.goesWith'))}</h2>
      <ul class="mt-3 flex flex-wrap gap-2">${others.map(({ tag: other, shared }) =>
        `<li><a class="badge badge-outline h-8 hover:border-base-content" href="../${other.slug}/">${escapeHTML(page_.tag(other.name))} <span class="text-base-content/60">${shared}</span></a></li>`).join('')}</ul>
    </section>` : ''}`,
      meta: {
        description: t('tag.description', { tag: page_.tag(tag.name), views: tag.views.map(view => view.title).join(', ') }),
        ...siteImage(page_),
      },
    }));
  }
}

// Crawlers: everything may be crawled; frames carry noindex
// themselves. The sitemap needs absolute URLs.
await writeFile(new URL('robots.txt', output), `User-agent: *\nAllow: /\n${publicOrigin ? `\nSitemap: ${new URL('sitemap.xml', publicOrigin).href}\n` : ''}`);
if (publicOrigin) {
  await writeFile(new URL('sitemap.xml', output), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapPaths.map(path => `  <url><loc>${escapeHTML(new URL(path, publicOrigin).href)}</loc></url>`).join('\n')}
</urlset>
`);
}

await writePwa(output);

console.log(`Built ${entries.length} views and ${tags.size} tag pages in ${buildLocales.length} languages.`);
