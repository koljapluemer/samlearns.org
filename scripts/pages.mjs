// The HTML of the site's pages: the head and header they share, a view's page
// and the front page's rows. scripts/build.mjs writes them.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { cardHTML, escapeHTML } from '../src/shared/card.mjs';
import { tagSlug } from '../src/shared/tags.mjs';

const root = new URL('../', import.meta.url);
const lucide = import.meta.resolve('lucide-static/package.json');

const brand = (file) => readFileSync(new URL(`brand/out/${file}`, root), 'utf8').trim();
// The site's public address. Production builds set it; link cards, canonical
// URLs and the sitemap need absolute URLs, so local builds leave them out.
export const publicOrigin = process.env.VIZINT_PUBLIC_ORIGIN;
export const siteDescription = 'Interactive visualizations and practice across a wide range of fields.';
export const siteCard = { file: 'og.png', source: 'src/og.png' };

// A link card image, with a content hash so chat apps and social sites,
// which cache cards by URL, pick up a new capture.
function cardImage(path, source) {
  const hash = createHash('sha256').update(readFileSync(new URL(source, root))).digest('hex').slice(0, 10);
  return `${path}?v=${hash}`;
}

// Link card, canonical URL and structured data for a public page.
function pageMeta(title, { description = '', path, image, imageSize = [1200, 630], imageAlt = '', jsonLD } = {}) {
  const tag = (attribute, name, content) => `\n  <meta ${attribute}="${name}" content="${escapeHTML(String(content))}">`;
  let meta = description ? tag('name', 'description', description) : '';
  if (!publicOrigin || path === undefined) return meta;
  const url = new URL(path, publicOrigin).href;
  meta += `\n  <link rel="canonical" href="${escapeHTML(url)}">`;
  meta += tag('property', 'og:type', 'website') + tag('property', 'og:site_name', 'samlearns.org')
    + tag('property', 'og:title', title) + tag('property', 'og:url', url);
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
export const siteImage = () => hasSiteCard()
  ? { image: cardImage(siteCard.file, siteCard.source), imageAlt: 'samlearns.org: interactive learning activities' }
  : {};

function icon(name) {
  const svg = readFileSync(new URL(`icons/${name}.svg`, lucide), 'utf8');
  return svg.replace('<svg', '<svg aria-hidden="true" focusable="false"').trimEnd();
}

function pageHead(title, prefix, script = '', meta = {}) {
  return `<!doctype html>
<html lang="en" data-theme="corporate">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHTML(title)}</title>
  <link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="${prefix}favicon-180.png">${pageMeta(title, meta)}
  <link rel="manifest" href="${prefix}manifest.webmanifest">
  <meta name="theme-color" content="#ffffff">
  <link rel="stylesheet" href="${prefix}site.css">
  <script type="module" src="${prefix}pwa.mjs"></script>
  ${script}
</head>`;
}

// The header search: suggestions while typing (src/shared/header-search.mjs);
// submitting opens the search page, which also works without JavaScript.
function headerSearch(prefix) {
  return `<form id="site-search" class="site-search" role="search" action="${prefix}learn/" method="get"
        data-index="${prefix}learn/search-index.json" data-root="${prefix || './'}">
        <div class="join w-full">
          <input class="input join-item min-w-0 flex-1" type="search" name="q" placeholder="Search activities"
            aria-label="Search learning material" role="combobox" aria-autocomplete="list" aria-expanded="false"
            aria-controls="site-search-list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
          <button class="btn btn-primary join-item" type="submit" aria-label="Search">${icon('search')}</button>
        </div>
        <div class="site-search-popup" hidden>
          <div id="site-search-list" role="listbox" aria-label="Suggestions"></div>
          <p class="site-search-note" hidden></p>
        </div>
        <p class="sr-only" role="status"></p>
      </form>`;
}

export function page(title, prefix, body, script = '', meta = {}, width = 'max-w-4xl', { search = true } = {}) {
  return `${pageHead(title, prefix, script, meta)}
<body class="min-h-screen bg-base-200/55 text-base-content antialiased">
  <header class="border-b border-base-300 bg-base-100">
    <nav class="navbar relative mx-auto min-h-16 ${width} gap-2 px-3 sm:gap-6 sm:px-8" aria-label="Main">
      <a class="brand-mark shrink-0 rounded-md text-primary" href="${prefix || './'}" aria-label="samlearns.org home">
        <span class="max-sm:hidden">${brand('wordmark.svg')}</span><span class="brand-tile sm:hidden">${brand('favicon.svg')}</span>
      </a>
      <div class="flex min-w-0 flex-1 justify-center">${search ? headerSearch(prefix) : ''}</div>
    </nav>
  </header>
  <main class="mx-auto ${width} px-4 py-8 sm:px-8 sm:py-12">${body}</main>
${search ? `  <script type="module" src="${prefix}header-search.mjs"></script>
` : ''}</body>
</html>
`;
}

// A view fills the window. Everything about it lives in a drawer behind one
// floating menu button; the credit stays in a thin line under the view, which
// opens the drawer at its Credits section.
export function viewPage({ slug, title, description, source, tags, preview, og }) {
  const section = (heading, body) => `<section class="grid gap-2">
          <h3 class="text-sm font-semibold">${heading}</h3>
          ${body}
        </section>`;
  const card = og ? { image: cardImage(`${slug}/og.png`, `src/views/${slug}/og.png`) }
    : preview ? { image: cardImage(`${slug}/preview.png`, `src/views/${slug}/preview.png`), imageSize: [768, 464] }
    : siteImage();
  const meta = {
    description, path: `${slug}/`, imageAlt: `A screenshot of the ${title} activity`, ...card,
    jsonLD: url => ({
      '@type': 'LearningResource', name: title, description, url,
      ...(publicOrigin && card.image ? { image: new URL(card.image, publicOrigin).href } : {}),
      ...(tags?.length ? { keywords: tags.join(', ') } : {}),
      learningResourceType: 'interactive simulation', interactivityType: 'active',
      isAccessibleForFree: true, inLanguage: 'en',
      isPartOf: { '@type': 'WebSite', name: 'samlearns.org', url: new URL('/', publicOrigin).href },
    }),
  };
  return `${pageHead(`${title} | samlearns.org`, '../', '<script type="module" src="../host.mjs"></script>', meta)}
<body class="h-dvh overflow-hidden bg-base-100 text-base-content antialiased">
  <h1 class="sr-only">${escapeHTML(title)}</h1>
  <template id="activity-template"><iframe title="${escapeHTML(title)}" allow="clipboard-write; web-share; autoplay; encrypted-media; fullscreen" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe></template>
  <main id="activity" data-entry="${slug}">
    <div class="view-loading" aria-hidden="true">${brand('wordmark-stacked.svg')}</div>
    <noscript><p class="alert alert-info m-4">Enable JavaScript to use this activity.</p></noscript>
  </main>
  <button id="menu-open" class="view-fab btn btn-circle" type="button" aria-label="Menu" title="Menu"
    aria-haspopup="dialog" aria-controls="view-menu">${icon('menu')}</button>
  <dialog id="view-menu" class="view-drawer" aria-labelledby="view-menu-title">
    <div class="flex min-h-full flex-col gap-6 p-5">
      <div class="flex items-center justify-between gap-2">
        <a class="link link-hover inline-flex items-center gap-1.5 text-sm" href="../">${icon('arrow-left')} All activities</a>
        <form method="dialog">
          <button class="btn btn-ghost btn-square btn-sm" aria-label="Close menu" autofocus>${icon('x')}</button>
        </form>
      </div>
      <div class="grid gap-2">
        <h2 id="view-menu-title" class="text-2xl leading-tight font-semibold tracking-tight">${escapeHTML(title)}</h2>
        <p class="text-sm leading-relaxed text-base-content/75">${escapeHTML(description)}</p>
      </div>
      ${tags?.length ? section('Tags', tagLinks(tags)) : ''}
      ${source ? `<section id="credits" class="grid gap-2" tabindex="-1">
          <h3 class="text-sm font-semibold">Credits</h3>
          <p class="text-sm leading-relaxed text-base-content/75">${escapeHTML(source)}</p>
        </section>` : ''}
      <div class="mt-auto grid gap-3 border-t border-base-300 pt-4">
        <ul class="menu -mx-3 w-auto p-0">
          <li><a class="min-h-11" href="../learn/">${icon('search')} Find learning material</a></li>
          <li id="fullscreen-item" hidden><button id="fullscreen-toggle" class="min-h-11" type="button">
            <span class="fullscreen-enter">${icon('maximize')} Browser fullscreen</span>
            <span class="fullscreen-exit">${icon('minimize')} Exit fullscreen</span>
          </button></li>
        </ul>
        <p id="save-line" class="text-sm text-base-content/75">Progress is kept on this device.</p>
      </div>
    </div>
  </dialog>
  ${source ? `<button id="credit-line" class="view-credit" type="button" aria-haspopup="dialog" aria-controls="view-menu"
    title="Credits">${icon('info')}<span>${escapeHTML(source)}</span></button>` : ''}
  <div class="view-notices" aria-live="polite">
    <div id="save-toast" class="view-toast view-toast-error" hidden>
      <p id="save-status" class="text-sm" role="status"></p>
      <button class="btn btn-ghost btn-sm" type="button" id="retry" hidden>${icon('rotate-ccw')} Retry</button>
    </div>
  </div>
</body>
</html>
`;
}

function tagLinks(tags = []) {
  if (!tags.length) return '';
  return `<ul class="flex flex-wrap gap-2" aria-label="Activity tags">${tags.map(tag =>
    `<li><a class="badge badge-outline h-8 hover:border-base-content" href="../tags/${tagSlug(tag)}/">${escapeHTML(tag)}</a></li>`
  ).join('')}</ul>`;
}

export function homeRow({ kind, title, views, more, limit }, index) {
  const id = `row-${index}`;
  const cards = views.map(({ slug, title, description, preview }) =>
    cardHTML({ path: `${slug}/`, title, description, preview: preview ? `${slug}/preview.png` : undefined }));
  const data = kind === 'recent' ? ` data-row="recent" data-limit="${limit}" hidden` : '';
  const heading = more ? `<a class="link link-hover" href="./${escapeHTML(more)}">${escapeHTML(title)}</a>` : escapeHTML(title);
  return `
  <section class="home-section" aria-labelledby="${id}"${data}>
    <div class="flex items-baseline justify-between gap-4">
      <h2 id="${id}" class="text-xl font-semibold">${heading}</h2>
      ${more ? `<a class="link link-primary shrink-0 text-sm" href="./${escapeHTML(more)}">See all</a>` : ''}
    </div>
    <div class="home-scroller mt-3"><ul class="home-row">${cards.join('')}</ul></div>
  </section>`;
}
