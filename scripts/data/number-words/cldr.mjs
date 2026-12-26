// Spells 0 to 100 with Unicode's CLDR number rules, a second opinion on
// languages.mjs. Writes cldr.json, which the tests compare with:
//
//   node scripts/data/number-words/cldr.mjs
//
// CLDR has no Egyptian Arabic. Data: Unicode License v3.
import { writeFile } from 'node:fs/promises';

const VERSION = 'release-48';
const LOCALES = { vie: 'vi', ita: 'it', arb: 'ar', fra: 'fr', hin: 'hi' };

/** Reads the rule sets of a CLDR rbnf file, as far as whole numbers to 100 need them. @param {string} xml */
function speller(xml) {
  /** @type {Map<string, { base: number, radix: number, body: string }[]>} */
  const sets = new Map();
  let rules;
  for (const line of (/<!\[CDATA\[([^]*?)\]\]>/u.exec(xml)?.[1] ?? '').split('\n')) {
    const name = /^(%%?[\w-]+):$/u.exec(line)?.[1];
    if (name) sets.set(name, rules = []);
    const rule = /^(\d+)(?:\/(\d+))?: ?(.*);$/u.exec(line);
    if (rule && rules) rules.push({ base: Number(rule[1]), radix: Number(rule[2] ?? 10), body: rule[3].replace(/^'/u, '') });
  }
  /** @param {string} set @param {number} n @returns {string} */
  function spell(set, n) {
    const found = sets.get(set)?.findLast(({ base }) => base <= n);
    if (!found) throw new Error(`No rule for ${n} in ${set}`);
    const { base, radix, body } = found;
    const divisor = base ? radix ** Math.floor(Math.log(base) / Math.log(radix) + 1e-9) : 1;
    const rest = n % divisor;
    // `[a|b]`: a if there is a rest, else b.
    return body.replace(/\[([^\]|]*)(?:\|([^\]]*))?\]/gu, (_, some, none = '') => rest ? some : none)
      .replace(/([<>=])(%[\w%-]+)?\1/gu, (_, sign, other = set) =>
        spell(other, sign === '=' ? n : sign === '>' ? rest : Math.floor(n / divisor)));
  }
  return (/** @type {number} */ n) => spell('%spellout-numbering', n).replaceAll('\u00ad', '');
}

const spelled = await Promise.all(Object.entries(LOCALES).map(async ([code, locale]) => {
  const url = `https://raw.githubusercontent.com/unicode-org/cldr/${VERSION}/common/rbnf/${locale}.xml`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const spell = speller(await response.text());
  return `  "${code}": ${JSON.stringify(Array.from({ length: 101 }, (_, n) => spell(n)))}`;
}));
await writeFile(new URL('cldr.json', import.meta.url), `{\n${spelled.join(',\n')}\n}\n`);
