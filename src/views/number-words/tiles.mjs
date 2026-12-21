// The tiles a number is built from: its own, and others that are easily
// mistaken for them.

/** @typedef {import('./model.mjs').Deck} Deck */
/** @typedef {import('./model.mjs').Token} Token */

/** Tiles offered beyond the number's own. */
const EXTRA = 4;

/**
 * @template T
 * @param {T[]} list @param {() => number} random
 */
function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** @param {Deck} deck @param {number} n @param {() => number} [random] @returns {Token[]} */
export function tilesFor(deck, n, random = Math.random) {
  const own = deck.numbers.get(n)?.tokens ?? [];
  const texts = new Set(own.map(({ text }) => text));
  /** Every form some number has. @type {Map<string, Token>} */
  const forms = new Map();
  for (const { tokens } of deck.numbers.values()) for (const token of tokens) if (!texts.has(token.text)) forms.set(token.text, token);

  const ids = new Set(own.map(({ part }) => part));
  const likes = new Set([...ids].map(id => deck.parts.get(id)?.like));
  const values = [...ids].map(id => deck.parts.get(id)?.value ?? NaN);
  /** Lower is closer. @param {Token} token */
  const distance = ({ part }) => {
    const { like, value = NaN } = deck.parts.get(part) ?? {};
    // Another form of the same word, or a word that resembles it: 3 and 30.
    if (ids.has(part) || values.includes(value)) return 0;
    if (likes.has(part) || (like && (ids.has(like) || likes.has(like)))) return 1;
    // A neighbour: 4 for 3, 40 for 30.
    return values.some(own => Math.abs(own - value) === (own >= 20 ? 10 : 1)) ? 2 : 3;
  };
  const others = shuffled([...forms.values()], random).map(token => ({ token, far: distance(token) }))
    .sort((a, b) => a.far - b.far).slice(0, EXTRA).map(({ token }) => token);
  return shuffled([...own, ...others], random);
}
