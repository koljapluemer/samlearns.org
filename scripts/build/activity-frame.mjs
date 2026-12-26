import { escapeHTML } from '../../src/shared/card.mjs';

/** Players a view may embed, by the name its manifest's `embeds` gives them. */
export const embedOrigins = { youtube: 'https://www.youtube-nocookie.com' };
/** Services a view may ask for public data, by the name its manifest's `connect` gives them. */
export const connectOrigins = { frankfurter: 'https://api.frankfurter.dev' };

// JSON inside <script> must not close the element.
const scriptJSON = value => JSON.stringify(value).replace(/</g, '\\u003c');

/**
 * A view as one self-contained HTML document. Everything it needs is inline,
 * apart from dataset packs and public data it may fetch from `connect` origins.
 */
export function activityFrame({
  title, common, styles, markup, code, sizing, media, modelTextures, images, fonts, embeds = [], context, packs = [], connect = [],
}) {
  const imageSources = images || modelTextures ? ['blob:'] : [];
  const policy = [
    "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
    ...(fonts ? ['font-src data:'] : []),
    ...(media ? ['media-src blob:'] : []),
    ...(embeds.length ? [`frame-src ${embeds.map(name => embedOrigins[name]).join(' ')}`] : []),
    ...(imageSources.length ? [`img-src ${imageSources.join(' ')}`] : []),
    ...(connect.length || modelTextures
      ? [`connect-src ${[...connect, ...(modelTextures ? ['blob:'] : [])].join(' ')}`]
      : []),
    "form-action 'none'", "base-uri 'none'",
  ].join('; ');
  const data = [
    context ? `<script type="application/json" id="theadoc-view">${scriptJSON(context)}</script>` : '',
    ...packs.map(({ id, base64 }) => `<script type="application/octet-stream" id="${escapeHTML(id)}">${base64}</script>`),
  ].join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="${escapeHTML(policy)}">
<title>${escapeHTML(title)}</title><style>${common}\n${styles}</style></head>
<body${sizing === 'viewport' ? '' : ' data-theadoc-content'}>${markup}${data}<script>${code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
}
