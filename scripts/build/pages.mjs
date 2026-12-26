// The HTML of the site's pages: the head and header they share, a view's page
// and the front page's rows. scripts/build/build.mjs writes them.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { cardHTML, escapeHTML } from '../../src/shared/card.mjs';
import { tagSlug } from '../../src/shared/tags.mjs';
import { autonyms, localePath, locales, ogLocales, sourceLocale } from '../../src/lib/i18n/locales.mjs';
import { buildLocales, siteTranslator, tagHeadings, tagLabels } from './i18n.mjs';

const root = new URL('../../', import.meta.url);
const lucide = import.meta.resolve('lucide-static/package.json');

const brand = (file) => readFileSync(new URL(`brand/out/${file}`, root), 'utf8').trim();
// The site's public address. Production builds set it; link cards, canonical
// URLs and the sitemap need absolute URLs, so local builds leave them out.
export const publicOrigin = process.env.THEADOC_PUBLIC_ORIGIN;

/**
 * What a page needs to know about where and in which language it is.
 * `path` is the page's address within its language, such as `world-map/`.
 * `root` leads to the site's files (scripts, previews, datasets), `base` to
 * the language's front page; links between pages stay within the language.
 * @param {string} locale @param {string} path
 */
export function pageContext(locale, path) {
  const up = (/** @type {string} */ folder) => '../'.repeat(folder.split('/').length - 1);
  return {
    locale, path, t: siteTranslator(locale), tag: tagLabels(locale), tagHeading: tagHeadings(locale),
    root: up(localePath(locale) + path), base: up(path),
    /** The same page in another language, from this page. @param {string} other */
    alternate(other) { return this.root + localePath(other) + path; },
  };
}
/** @typedef {ReturnType<typeof pageContext>} PageContext */
export const siteCard = { file: 'og.png', source: 'src/og.png' };

// A link card image, with a content hash so chat apps and social sites,
// which cache cards by URL, pick up a new capture.
function cardImage(path, source) {
  const hash = createHash('sha256').update(readFileSync(new URL(source, root))).digest('hex').slice(0, 10);
  return `${path}?v=${hash}`;
}

// Link card, canonical URL and structured data for a public page.
function pageMeta(site, title, { description = '', image, imageSize = [1200, 630], imageAlt = '', jsonLD, index = true } = {}) {
  const page = localePath(site.locale) + site.path;
  const tag = (attribute, name, content) => `\n  <meta ${attribute}="${name}" content="${escapeHTML(String(content))}">`;
  let meta = description ? tag('name', 'description', description) : '';
  if (!publicOrigin || !index) return meta;
  const url = new URL(page, publicOrigin).href;
  meta += `\n  <link rel="canonical" href="${escapeHTML(url)}">`;
  // The same page in each language; search engines show the reader's.
  for (const other of locales) {
    meta += `\n  <link rel="alternate" hreflang="${other}" href="${escapeHTML(new URL(localePath(other) + site.path, publicOrigin).href)}">`;
  }
  meta += `\n  <link rel="alternate" hreflang="x-default" href="${escapeHTML(new URL(site.path, publicOrigin).href)}">`;
  meta += tag('property', 'og:type', 'website') + tag('property', 'og:site_name', 'samlearns.org')
    + tag('property', 'og:title', title) + tag('property', 'og:url', url)
    + tag('property', 'og:locale', ogLocales[site.locale] ?? ogLocales[sourceLocale]);
  if (description) meta += tag('property', 'og:description', description);
  if (image) {
    meta += tag('property', 'og:image', new URL(image, publicOrigin).href)
      + tag('property', 'og:image:width', imageSize[0]) + tag('property', 'og:image:height', imageSize[1]);
    if (imageAlt) meta += tag('property', 'og:image:alt', imageAlt);
  }
  meta += tag('name', 'twitter:card', image ? 'summary_large_image' : 'summary');
  if (jsonLD) {
    const json = JSON.stringify({ '@context': 'https://schema.org', ...jsonLD(url) }).replace(/</g, '\\u003c');
    meta += `\n  <script type="application/ld+json">${json}</script>`;
  }
  return meta;
}

// Made by npm run previews; a first capture runs before it exists.
export const hasSiteCard = () => statSync(new URL(siteCard.source, root), { throwIfNoEntry: false })?.isFile() ?? false;
/** @param {PageContext} site */
export const siteImage = site => hasSiteCard()
  ? { image: cardImage(siteCard.file, siteCard.source), imageAlt: site.t('site.cardAlt') }
  : {};

function icon(name) {
  const svg = readFileSync(new URL(`icons/${name}.svg`, lucide), 'utf8');
  return svg.replace('<svg', '<svg aria-hidden="true" focusable="false"').trimEnd();
}

// `locale.js` sends a visitor who prefers another language to this page in it;
// it runs before the page shows. See src/shared/locale.js.
function pageHead(site, title, script = '', meta = {}) {
  const prefix = site.root;
  return `<!doctype html>
<html lang="${site.locale}" data-theme="corporate" data-root="${prefix}" data-base="${site.base}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHTML(title)}</title>
  <link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="${prefix}favicon-180.png">${pageMeta(site, title, meta)}
  <link rel="manifest" href="${prefix}manifest.webmanifest">
  <meta name="theme-color" content="#ffffff">
  <link rel="stylesheet" href="${prefix}site.css">
  <script src="${prefix}locale.js" data-path="${escapeHTML(site.path)}" data-locales="${escapeHTML(JSON.stringify(Object.fromEntries(locales.map(locale => [locale, localePath(locale)]))))}"></script>
  <script type="module" src="${prefix}pwa.mjs"></script>
  ${script}
  <script>window.goatcounter = {path: function (p) { return location.host + p }}</script>
  <script data-goatcounter="https://koljasam.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
</head>`;
}

// The header search: suggestions while typing (src/shared/header-search.mjs);
// submitting opens the search page, which also works without JavaScript.
function headerSearch({ t, base, root }) {
  return `<form id="site-search" class="site-search" role="search" action="${base}learn/" method="get"
        data-index="${base}learn/search-index.json" data-base="${base || './'}" data-root="${root || './'}">
        <div class="join w-full">
          <input class="input join-item min-w-0 flex-1" type="search" name="q" placeholder="${escapeHTML(t('search.placeholder'))}"
            aria-label="${escapeHTML(t('search.label'))}" role="combobox" aria-autocomplete="list" aria-expanded="false"
            aria-controls="site-search-list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
          <button class="btn btn-primary join-item" type="submit" aria-label="${escapeHTML(t('search.submit'))}">${icon('search')}</button>
        </div>
        <div class="site-search-popup" hidden>
          <div id="site-search-list" role="listbox" aria-label="${escapeHTML(t('search.suggestions'))}"></div>
          <p class="site-search-note" hidden></p>
        </div>
        <p class="sr-only" role="status"></p>
      </form>`;
}

// The language switcher: each language by its own name, linking to this page
// in it. src/shared/locale.js remembers the one chosen.
// `short` shows language codes on narrow screens, where the header has little room.
function languageLinks(site, linkClass, short = false) {
  return buildLocales.map(locale => `<a class="${linkClass}" href="${site.alternate(locale) || './'}" lang="${locale}" hreflang="${locale}" data-locale="${locale}"${
    locale === site.locale ? ' aria-current="true"' : ''}>${short
    ? `<span class="sm:hidden" aria-hidden="true">${locale.split('-')[0].toUpperCase()}</span><span class="max-sm:sr-only">${escapeHTML(autonyms[locale])}</span>`
    : escapeHTML(autonyms[locale])}</a>`);
}

/**
 * A page of the site with its header.
 * @param {PageContext} site
 * @param {{ title: string, body: string, script?: string, meta?: object, width?: string, search?: boolean }} content
 */
export function page(site, { title, body, script = '', meta = {}, width = 'max-w-4xl', search = true }) {
  const { t, root: prefix, base } = site;
  return `${pageHead(site, title, script, meta)}
<body class="min-h-screen bg-base-200/55 text-base-content antialiased">
  <header class="border-b border-base-300 bg-base-100">
    <nav class="navbar relative mx-auto min-h-16 ${width} gap-2 px-3 sm:gap-6 sm:px-8" aria-label="${escapeHTML(t('site.nav'))}">
      <a class="brand-mark shrink-0 rounded-md text-primary" href="${base || './'}" aria-label="${escapeHTML(t('site.home'))}">
        <span class="max-sm:hidden">${brand('wordmark.svg')}</span><span class="brand-tile sm:hidden">${brand('favicon.svg')}</span>
      </a>
      <div class="flex min-w-0 flex-1 justify-center">${search ? headerSearch(site) : ''}</div>
      <div class="flex shrink-0 gap-3 text-sm" role="group" aria-label="${escapeHTML(t('site.language'))}">${
        languageLinks(site, 'link link-hover aria-[current]:font-semibold aria-[current]:no-underline', true).join('')}</div>
    </nav>
  </header>
  <main class="mx-auto ${width} px-4 py-8 sm:px-8 sm:py-12">${body}</main>
  <footer class="mx-auto ${width} px-4 pb-8 text-sm text-base-content/75 sm:px-8">
    <p>${escapeHTML(t('site.privacy'))}</p>
  </footer>
${search ? `  <script type="module" src="${prefix}header-search.mjs"></script>
` : ''}</body>
</html>
`;
}

// A view fills the window. Everything about it lives in a drawer behind one
// floating menu button; the credit stays in a thin line under the view, which
// opens the drawer at its Credits section.
/** @param {PageContext} site @param {any} entry the catalog entry in the page's language */
export function viewPage(site, { slug, title, description, source, tags, preview, og, locales: viewLocales = [sourceLocale] }) {
  const { t, root, base } = site;
  const section = (heading, body) => `<section class="grid gap-2">
          <h3 class="text-sm font-semibold">${heading}</h3>
          ${body}
        </section>`;
  const card = og ? { image: cardImage(`${slug}/og.png`, `src/views/${slug}/og.png`) }
    : preview ? { image: cardImage(`${slug}/preview.png`, `src/views/${slug}/preview.png`), imageSize: [768, 464] }
    : siteImage(site);
  const meta = {
    description, imageAlt: t('view.screenshotAlt', { title }), ...card,
    jsonLD: url => ({
      '@type': 'LearningResource', name: title, description, url,
      ...(publicOrigin && card.image ? { image: new URL(card.image, publicOrigin).href } : {}),
      ...(tags?.length ? { keywords: tags.join(', ') } : {}),
      learningResourceType: 'interactive simulation', interactivityType: 'active',
      isAccessibleForFree: true, inLanguage: viewLocales,
      isPartOf: { '@type': 'WebSite', name: 'samlearns.org', url: new URL('/', publicOrigin).href },
    }),
  };
  return `${pageHead(site, `${title} | samlearns.org`, `<script type="module" src="${root}host.mjs"></script>`, meta)}
<body class="h-dvh overflow-hidden bg-base-100 text-base-content antialiased">
  <h1 class="sr-only">${escapeHTML(title)}</h1>
  <template id="activity-template"><iframe title="${escapeHTML(title)}" allow="clipboard-write; web-share; autoplay; encrypted-media; fullscreen" sandbox="allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox"></iframe></template>
  <main id="activity" data-entry="${slug}">
    <div class="view-loading" aria-hidden="true">${brand('wordmark-stacked.svg')}</div>
    <noscript><p class="alert alert-info m-4">${escapeHTML(t('view.noscript'))}</p></noscript>
  </main>
  <button id="menu-open" class="view-fab btn btn-circle" type="button" aria-label="${escapeHTML(t('view.menu'))}" title="${escapeHTML(t('view.menu'))}"
    aria-haspopup="dialog" aria-controls="view-menu">${icon('menu')}</button>
  <dialog id="view-menu" class="view-drawer" aria-labelledby="view-menu-title">
    <div class="flex min-h-full flex-col gap-6 p-5">
      <div class="flex items-center justify-between gap-2">
        <a class="link link-hover inline-flex items-center gap-1.5 text-sm" href="${base}">${icon('arrow-left')} ${escapeHTML(t('view.all'))}</a>
        <form method="dialog">
          <button class="btn btn-ghost btn-square btn-sm" aria-label="${escapeHTML(t('view.closeMenu'))}" autofocus>${icon('x')}</button>
        </form>
      </div>
      <div class="grid gap-2">
        <h2 id="view-menu-title" class="text-2xl leading-tight font-semibold tracking-tight">${escapeHTML(title)}</h2>
        <p class="text-sm leading-relaxed text-base-content/75">${escapeHTML(description)}</p>
      </div>
      <div id="view-settings" class="view-settings"></div>
      ${tags?.length ? section(escapeHTML(t('view.tags')), tagLinks(site, tags)) : ''}
      ${source ? `<section id="credits" class="grid gap-2" tabindex="-1">
          <h3 class="text-sm font-semibold">${escapeHTML(t('view.credits'))}</h3>
          <p class="text-sm leading-relaxed text-base-content/75">${escapeHTML(source)}</p>
        </section>` : ''}
      <div class="mt-auto grid gap-3 border-t border-base-300 pt-4">
        <ul class="menu -mx-3 w-auto p-0">
          <li><a class="min-h-11" href="${base}learn/">${icon('search')} ${escapeHTML(t('learn.title'))}</a></li>
          <li id="fullscreen-item" hidden><button id="fullscreen-toggle" class="min-h-11" type="button">
            <span class="fullscreen-enter">${icon('maximize')} ${escapeHTML(t('view.fullscreen'))}</span>
            <span class="fullscreen-exit">${icon('minimize')} ${escapeHTML(t('view.exitFullscreen'))}</span>
          </button></li>
        </ul>
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm" role="group" aria-label="${escapeHTML(t('site.language'))}">${
          languageLinks(site, 'link link-hover aria-[current]:font-semibold aria-[current]:no-underline').join('')}</div>
        <p id="save-line" class="text-sm text-base-content/75">${escapeHTML(t('site.privacy'))}</p>
      </div>
    </div>
  </dialog>
  ${source ? `<button id="credit-line" class="view-credit" type="button" aria-haspopup="dialog" aria-controls="view-menu"
    title="${escapeHTML(t('view.credits'))}">${icon('info')}<span>${escapeHTML(source)}</span></button>` : ''}
  <div class="view-notices" aria-live="polite">
    <div id="save-toast" class="view-toast view-toast-error" hidden>
      <p id="save-status" class="text-sm" role="status"></p>
      <button class="btn btn-ghost btn-sm" type="button" id="retry" hidden>${icon('rotate-ccw')} ${escapeHTML(t('view.retry'))}</button>
    </div>
  </div>
</body>
</html>
`;
}

function tagLinks(site, tags = []) {
  if (!tags.length) return '';
  return `<ul class="flex flex-wrap gap-2" aria-label="${escapeHTML(site.t('view.tagsLabel'))}">${tags.map(tag =>
    `<li><a class="badge badge-outline h-8 hover:border-base-content" href="${site.base}tags/${tagSlug(tag)}/">${escapeHTML(site.tag(tag))}</a></li>`
  ).join('')}</ul>`;
}

/** @param {PageContext} site @param {any} row a row of scripts/build/home-rows.mjs with its views in the page's language */
export function homeRow(site, { kind, tag, views, more, limit }, index) {
  const { t } = site;
  const id = `row-${index}`;
  const title = kind === 'tag' ? site.tagHeading(tag)
    : kind === 'recent' ? t('home.recent') : kind === 'added' ? t('home.added') : t('home.updated');
  const cards = views.map(view => cardHTML(viewCard(site, view)));
  const data = kind === 'recent' ? ` data-row="recent" data-limit="${limit}" hidden` : '';
  const heading = more ? `<a class="link link-hover" href="./${escapeHTML(more)}">${escapeHTML(title)}</a>` : escapeHTML(title);
  return `
  <section class="home-section" aria-labelledby="${id}"${data}>
    <div class="flex items-baseline justify-between gap-4">
      <h2 id="${id}" class="text-xl font-semibold">${heading}</h2>
      ${more ? `<a class="link link-primary shrink-0 text-sm" href="./${escapeHTML(more)}">${escapeHTML(t('home.seeAll'))}</a>` : ''}
    </div>
    <div class="home-scroller mt-3"><ul class="home-row">${cards.join('')}</ul></div>
  </section>`;
}

/** A view's card, linked from a page of the site. @param {PageContext} site @param {any} view */
export const viewCard = (site, { slug, title, description, preview }) => ({
  href: `${site.base}${slug}/`, title, description, image: preview ? `${site.root}${slug}/preview.png` : undefined,
});
