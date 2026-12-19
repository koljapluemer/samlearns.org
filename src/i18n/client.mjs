// `t` for the site's own scripts (src/shared). The build bundles this module
// to `i18n.mjs` next to them, and writes the page language's messages to
// `i18n/site.<locale>.mjs`, with English beside them as the fallback.
import { translator } from '../lib/i18n/core.mjs';

const locale = document.documentElement.lang || 'en';
const { default: catalogs, mark } = await import(new URL(`./i18n/site.${locale}.mjs`, import.meta.url).href);

export const t = translator(locale, catalogs, { mark });
export { locale };
