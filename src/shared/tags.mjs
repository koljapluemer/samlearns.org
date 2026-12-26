// Tags name topics. Two spellings that differ only in case or spacing are one
// tag, and each tag has a page at `tags/<slug>/`. The build and the browser
// share this.
import { caseFold, tidy } from './signals.mjs';

/**
 * The tag's identity: tidied and case-folded, exactly as the value of its
 * `topic:` ref is (`parseRef` in signals.mjs). So `Straße` and `STRASSE` are
 * one tag, with one page and one ref.
 * @param {string} tag
 */
export const tagKey = tag => caseFold(tidy(tag));

/** The tag page's folder name, such as `k-space` or `lorentz-force`. @param {string} tag */
export const tagSlug = tag => tagKey(tag).normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'tag';

/**
 * A tag as a heading: `magnetic field` becomes `Magnetic field`; a tag
 * spelled with capitals of its own, such as `fMRI`, stays as it is.
 * @param {string} tag
 */
export const tagTitle = tag => (/\p{Lu}/u.test(tag.split(/\s/u)[0]) ? tag : tag.charAt(0).toUpperCase() + tag.slice(1));
