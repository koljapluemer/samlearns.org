// The little markup of cards, tasks and explanations: `[[…]]` is a blank and
// `$…$` a formula. A blank may hold a formula and a formula a blank. Formulas
// are written as they read, `a^{−1} · b ≡ 1 mod n`; `tex` turns that into TeX,
// which KaTeX sets.
import katex from 'katex';

const BLANK = /\[\[(.+?)\]\]/gu;
/** The colour of blanks, as in activity.css. */
const INK = '#254c86';

/** What the blanks hold. @param {string} source */
export const blanks = source => [...source.matchAll(BLANK)].map(([, text]) => text);

/** Without markup, for notes and for names. @param {string} source @param {string} [blank] shown for each blank; without it, what it holds */
export const plain = (source, blank) => source.replace(BLANK, (_, text) => blank ?? text).replaceAll('$', '').replace(/\^\{(.+?)\}/gu, '^$1');

/**
 * A formula as TeX, its blanks empty unless `revealed`.
 * @param {string} formula @param {boolean} [revealed]
 */
export function tex(formula, revealed = false) {
  const congruence = /[≡≢]/u.test(formula);
  const convert = (/** @type {string} */ part) => part.replace(/\s*\bmod\s+(\w+)|·|≢|\u2003|\s*%|[A-Za-z]{2,}|[A-Z]/gu, (found, modulus) => {
    if (modulus) return congruence ? `\\pmod{${modulus}}` : ` \\bmod ${modulus}`;
    if (found === '·') return '\\cdot ';
    if (found === '\u2003') return '\\quad ';
    if (found === '≢') return '\\not\\equiv ';
    if (found.endsWith('%')) return '\\,\\%';
    return found.length > 1 ? `\\operatorname{${found}}` : `\\mathrm{${found}}`;
  });
  // Equations in a row stand apart; the arguments of a function do not.
  const spaced = /[=≡→]/u.test(formula) ? formula.replace(/, (?![^(]*\))/gu, ',\u2003') : formula;
  return spaced.split(/\[\[(.+?)\]\]/u).map((part, index) => index % 2
    ? `\\textcolor{${INK}}{\\underline{${revealed ? convert(part) : '\\hspace{4em}\\vphantom{b}'}}}` : convert(part)).join('');
}

/** A formula, set. @param {string} formula @param {{ revealed?: boolean, blank?: string }} [options] */
export function math(formula, { revealed = false, blank = '' } = {}) {
  const node = document.createElement('span');
  katex.render(tex(formula, revealed), node, { throwOnError: false });
  if (!revealed && blanks(formula).length) {
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', plain(formula, blank));
  }
  return node;
}

/**
 * Text with its formulas set and its blanks drawn.
 * @param {string} source @param {{ revealed?: boolean, blank?: string }} [options] `blank` names an empty blank
 * @returns {Node[]}
 */
export function rich(source, options = {}) {
  /** @type {Node[]} */
  const nodes = [];
  let end = 0;
  for (const match of source.matchAll(/\$(.+?)\$([.,:;?!)]*)|\[\[(.+?)\]\]/gu)) {
    nodes.push(document.createTextNode(source.slice(end, match.index)));
    end = match.index + match[0].length;
    const [, formula, after, held] = match;
    if (formula) {
      const set = math(formula, options);
      // Else a line could start with the full stop.
      if (after) set.append(after);
      if (after && formula.length < 12) set.style.whiteSpace = 'nowrap';
      nodes.push(set);
      continue;
    }
    const blank = document.createElement('span');
    blank.className = 'blank';
    if (options.revealed) blank.append(...rich(held));
    else {
      blank.textContent = '\u00a0';
      blank.setAttribute('role', 'img');
      blank.setAttribute('aria-label', options.blank ?? '');
    }
    nodes.push(blank);
  }
  nodes.push(document.createTextNode(source.slice(end)));
  return nodes;
}
