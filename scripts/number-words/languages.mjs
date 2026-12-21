// How each language builds its numbers from 0 to 100, for build.mjs.
//
// A part is one thing to learn: a word (`3`, `30`), another form of a word
// (`5-after`, Vietnamese lăm) or a rule that joins words. A number lists its
// tokens in spoken order, and its rule if it has one. All quirks of a
// language belong here: what reads the data knows only parts and numbers.

/** @typedef {{ id: string, text: string, value?: number, like?: string, rule?: true, hint?: string }} Part */
/** @typedef {{ part: string, text: string }} Token */
/** @typedef {{ n: number, text: string, tokens: Token[], rule?: string, also?: { text: string, tokens: Token[] }[], hint?: string }} Entry */
/** @typedef {{ parts: Part[], numbers: Entry[] }} NumberWords */
/** @typedef {{ tokens: Token[], rule?: string, text?: string, also?: { text: string, tokens: Token[] }[] }} Built */

const TENS = [20, 30, 40, 50, 60, 70, 80, 90];
/** @param {number} from @param {number} to */
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Parts named by their value. @param {number[]} values @param {string} words separated by `, ` @param {(value: number) => string | undefined} [like] @returns {Part[]} */
function words(values, words, like = () => undefined) {
  const list = words.split(', ');
  if (list.length !== values.length) throw new Error(`${list.length} words for ${values.length} numbers: ${words}`);
  return values.map((value, index) => {
    const [text, hint] = list[index].split('/');
    const resembles = like(value);
    return { id: String(value), text, value, ...resembles && { like: resembles }, ...hint && { hint } };
  });
}

/** Builds 0 to 100. @param {Part[]} parts @param {(n: number, token: (id: string | number, text?: string) => Token) => Built} build @returns {NumberWords} */
function numbers(parts, build) {
  const byId = new Map(parts.map(part => [part.id, part]));
  const get = (/** @type {string} */ id) => {
    const part = byId.get(id);
    if (!part) throw new Error(`No part ${id}`);
    return part;
  };
  return {
    parts,
    numbers: range(0, 100).map(n => {
      const { tokens, rule, text, also } = build(n, (id, own) => ({ part: String(id), text: own ?? get(String(id)).text }));
      const hints = tokens.map(({ part }) => get(part).hint);
      return {
        n, text: text ?? tokens.map(token => token.text).join(' '), tokens, ...rule && { rule }, ...also && { also },
        ...hints.every(Boolean) && { hint: hints.join(' ') },
      };
    }),
  };
}

const unitOf = (/** @type {number} */ ten) => String(ten / 10);

const vie = () => numbers([
  ...words(range(0, 10), 'không, một, hai, ba, bốn, năm, sáu, bảy, tám, chín, mười'),
  { id: 'teens', text: 'mười + …', rule: true },
  { id: 'tens', text: 'mươi', rule: true },
  { id: '1-after', text: 'mốt', value: 1, like: '1' },
  { id: '4-after', text: 'tư', value: 4, like: '4' },
  { id: '5-after', text: 'lăm', value: 5, like: '5' },
  { id: '100', text: 'trăm', value: 100 },
], (n, token) => {
  const ten = Math.floor(n / 10), unit = n % 10;
  if (n === 100) return { tokens: [token(1), token(100)] };
  if (n <= 10) return { tokens: [token(n)] };
  if (ten === 1) return { tokens: [token(10), token(unit === 5 ? '5-after' : unit)], rule: 'teens' };
  const head = [token(ten), token('tens')];
  if (!unit) return { tokens: head, rule: 'tens' };
  const tokens = [...head, token([1, 4, 5].includes(unit) ? `${unit}-after` : unit)];
  if (unit !== 4) return { tokens, rule: 'tens' };
  const plain = [...head, token(4)];
  return { tokens, rule: 'tens', also: [{ text: plain.map(({ text }) => text).join(' '), tokens: plain }] };
});

const ita = () => numbers([
  ...words(range(0, 19), 'zero, uno, due, tre, quattro, cinque, sei, sette, otto, nove, dieci, undici, dodici, tredici, quattordici, quindici, sedici, diciassette, diciotto, diciannove',
    n => n > 10 ? String(n - 10) : undefined),
  ...words(TENS, 'venti, trenta, quaranta, cinquanta, sessanta, settanta, ottanta, novanta', unitOf),
  { id: 'join', text: 'venti + due', rule: true },
  { id: 'elide', text: 'vent(i) + uno', rule: true, like: 'join' },
  { id: '3-after', text: 'tré', value: 3, like: '3' },
  ...words([100], 'cento'),
], (n, token) => {
  const ten = n - n % 10, unit = n % 10;
  if (n < 20 || !unit || n === 100) return { tokens: [token(n)] };
  const elided = unit === 1 || unit === 8;
  const first = token(ten);
  const tokens = [elided ? { ...first, text: first.text.slice(0, -1) } : first, token(unit === 3 ? '3-after' : unit)];
  return { tokens, rule: elided ? 'elide' : 'join', text: tokens.map(({ text }) => text).join('') };
});

const joinedAnd = (/** @type {Token[]} */ [unit, and, ten]) => `${unit.text} ${and.text}${ten.text}`;

// Cairene forms, from Omniglot and elon.io, unvowelled. Where their spellings
// differ (13, 18), the one elon.io lists first.
const arz = () => numbers([
  ...words(range(0, 19), 'صفر/ṣifr, واحد/wāḥid, اتنين/itnēn, تلاتة/talāta, أربعة/arbaʿa, خمسة/khamsa, ستة/sitta, سبعة/sabʿa, تمانية/tamanya, تسعة/tisʿa, عشرة/ʿashara, '
    + 'حداشر/ḥidāshar, اتناشر/itnāshar, تلاتاشر/talattāshar, أربعتاشر/arbaʿtāshar, خمستاشر/khamastāshar, ستاشر/sittāshar, سبعتاشر/sabaʿtāshar, تمنتاشر/tamantāshar, تسعتاشر/tisaʿtāshar',
    n => n > 10 ? String(n - 10) : undefined),
  ...words(TENS, 'عشرين/ʿishrīn, تلاتين/talatīn, أربعين/arbiʿīn, خمسين/khamsīn, ستين/sittīn, سبعين/sabʿīn, تمانين/tamanīn, تسعين/tisʿīn', ten => ten === 20 ? '10' : unitOf(ten)),
  { id: 'and', text: 'و', rule: true, hint: 'wi' },
  ...words([100], 'مية/miyya'),
], (n, token) => {
  const unit = n % 10;
  if (n <= 20 || !unit) return { tokens: [token(n)] };
  const tokens = [token(unit), token('and'), token(n - unit)];
  return { tokens, rule: 'and', text: joinedAnd(tokens) };
});

// Counting forms: masculine, nominative, without case endings.
const arb = () => numbers([
  ...words(range(0, 10), 'صفر/ṣifr, واحد/wāḥid, اثنان/ithnān, ثلاثة/thalātha, أربعة/arbaʿa, خمسة/khamsa, ستة/sitta, سبعة/sabʿa, ثمانية/thamāniya, تسعة/tisʿa, عشرة/ʿashara'),
  { id: 'teens', text: 'عشر', rule: true, hint: 'ʿashar' },
  { id: '1-teen', text: 'أحد', value: 1, like: '1', hint: 'aḥad' },
  { id: '2-teen', text: 'اثنا', value: 2, like: '2', hint: 'ithnā' },
  ...words(TENS, 'عشرون/ʿishrūn, ثلاثون/thalāthūn, أربعون/arbaʿūn, خمسون/khamsūn, ستون/sittūn, سبعون/sabʿūn, ثمانون/thamānūn, تسعون/tisʿūn', ten => ten === 20 ? '10' : unitOf(ten)),
  { id: 'and', text: 'و', rule: true, hint: 'wa' },
  ...words([100], 'مائة/miʾa'),
], (n, token) => {
  const unit = n % 10;
  if (n > 10 && n < 20) return { tokens: [token(unit < 3 ? `${unit}-teen` : unit), token('teens')], rule: 'teens' };
  if (n <= 20 || !unit) return { tokens: [token(n)] };
  const tokens = [token(unit), token('and'), token(n - unit)];
  return { tokens, rule: 'and', text: joinedAnd(tokens) };
});

/** By ISO 639-3 code. @type {Record<string, () => NumberWords>} */
export const languages = { vie, arz, arb, ita };

/** Languages that only try the format, for the tests: vigesimal French, and Hindi with a word for each number. */
export const samples = {
  fra: () => numbers([
    ...words(range(0, 16), 'zéro, un, deux, trois, quatre, cinq, six, sept, huit, neuf, dix, onze, douze, treize, quatorze, quinze, seize'),
    ...words([20, 30, 40, 50, 60, 80, 100], 'vingt, trente, quarante, cinquante, soixante, quatre-vingts, cent'),
    { id: 'join', text: '-', rule: true },
    { id: 'et', text: 'et', rule: true, like: 'join' },
  ], (n, token) => {
    if (n <= 16 || n === 80 || n === 100 || (n < 70 && n % 10 === 0)) return { tokens: [token(n)] };
    const base = n > 80 ? 80 : n >= 60 ? 60 : n - n % 10;
    const rest = n - base;
    const et = base < 80 && (rest === 1 || rest === 11) && n > 20;
    const tail = rest > 16 ? [token(10), token(rest - 10)] : [token(rest)];
    const tokens = [token(base, base === 80 ? 'quatre-vingt' : undefined), ...et ? [token('et')] : [], ...tail];
    return { tokens, rule: et ? 'et' : 'join', text: tokens.map(({ text }) => text).join('-') };
  }),
  /** @param {string[]} spelled */
  hin: spelled => numbers(words(range(0, 100), spelled.join(', ')), (n, token) => ({ tokens: [token(n)] })),
};
