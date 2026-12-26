// Refreshes the exchange rates the Currency conversion view carries, for when
// it cannot ask for today's: `node scripts/data/currency-conversion/rates.mjs`.
// Frankfurter (https://frankfurter.dev) blends the reference rates central
// banks publish; it needs no key. The view asks the same service for newer rates.
import { writeFile } from 'node:fs/promises';

const api = 'https://api.frankfurter.dev/v2';
const file = new URL('../../../src/views/currency-conversion/rates.mjs', import.meta.url);
/** Listed as currencies, but nobody pays with them: metals, drawing rights, offshore yuan. */
const NOT_MONEY = /^(X(?!AF|OF|CD|PF|CG)..|CNH)$/u;
/** The view names currencies with these; what they do not know (Guernsey's pound, say) has no name to show. */
const names = new Intl.DisplayNames('en', { type: 'currency' });

/** @param {{ iso_code: string, type: string }[]} currencies @param {{ date: string, quote: string, rate: number }[]} quotes */
export function snapshotOf(currencies, quotes) {
  const money = new Set(currencies.filter(({ iso_code: code, type }) => type === 'currency' && !NOT_MONEY.test(code) && names.of(code) !== code).map(({ iso_code: code }) => code));
  const kept = quotes.filter(({ quote, rate }) => money.has(quote) && Number.isFinite(rate) && rate > 0).sort((a, b) => a.quote.localeCompare(b.quote));
  if (kept.length < 100) throw new Error(`Only ${kept.length} rates: the service answers differently than expected`);
  const date = kept.map(quote => quote.date).sort().at(-1);
  return { date, rates: Object.fromEntries([['EUR', 1], ...kept.map(({ quote, rate }) => [quote, rate])].sort(([a], [b]) => a.localeCompare(b))) };
}

/** @param {{ date?: string, rates: Record<string, number> }} snapshot */
export const serialize = ({ date, rates }) => `// Written by scripts/data/currency-conversion/rates.mjs. Do not edit.
/** What one euro buys, by ISO 4217 code, on \`date\`. Source: Frankfurter, from central banks' reference rates. */
export const snapshot = {
  date: ${JSON.stringify(date)},
  rates: {
${Object.entries(rates).map(([code, rate]) => `    ${code}: ${rate},`).join('\n')}
  },
};
`;

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  const get = async (/** @type {string} */ path) => {
    const response = await fetch(api + path);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.json();
  };
  const snapshot = snapshotOf(await get('/currencies'), await get('/rates?base=EUR'));
  await writeFile(file, serialize(snapshot));
  console.log(`${Object.keys(snapshot.rates).length} rates of ${snapshot.date}`);
}
