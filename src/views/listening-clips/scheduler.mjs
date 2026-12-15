// Chooses the next clip. Ported from the HTC One X+ listening prototype
// (gallery/src/scheduler.rs); pure, so it can be tested on fixed histories.
//
// Two things are learned from the view's own events: a listening offset, from
// how first-play gist ratings compare with the predicted understanding, and an
// FSRS memory of each target word, from the occasional "did you hear it?"
// check. Words without a memory start from their frequency rank, nudged by
// what other views saw (`hints`).

/**
 * @typedef {{
 *   id: string, video: string, start: number, end: number, text: string, lemma: string, form: string,
 *   words: string[], group?: string, channel?: string, visual?: string,
 * }} Clip
 * @typedef {0 | 1 | 2} Grade missed, caught part of it, understood
 * @typedef {{ clip: string, at: number, grade: Grade, plays: number, revealed: boolean, target?: string, heard?: boolean }} Review
 * @typedef {{ at: number, stability: number, difficulty: number }} Memory times in seconds
 * @typedef {{ ranks: Record<string, number>, hints?: Map<string, number>, now?: number }} Knowledge
 *   hints maps a word to the share of other views' scored events that went well
 */

// FSRS-6 default weights, shared with the Tatoeba learner.
const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];
const DAY = 86400;
const FALLBACK_RANK = 2500;
/** A memory below this recall is due. */
export const DUE = 0.9;
/**
 * A clip does not return within this many ratings while another can play.
 * (The prototype only kept the clip just played from repeating, so a small
 * pool brought its easiest clip back after a single other one.)
 */
export const RECENT = 5;
/** Every this many gist ratings, a clean first play is followed by a target check. */
export const CHECK_EVERY = 3;

/** @param {Memory} memory @param {number} now seconds */
export function recall(memory, now) {
  const factor = 0.9 ** (-1 / W[20]) - 1;
  const days = Math.max(0, now - memory.at) / DAY;
  return (1 + factor * days / memory.stability) ** -W[20];
}

/** @param {Memory | undefined} old @param {number} at seconds @param {boolean} heard @returns {Memory} */
export function remember(old, at, heard) {
  const grade = heard ? 3 : 1;
  const initialDifficulty = (/** @type {number} */ g) => W[4] - Math.exp((g - 1) * W[5]) + 1;
  if (!old) return { at, stability: W[grade - 1], difficulty: clamp(initialDifficulty(grade), 1, 10) };
  const d = old.difficulty;
  const s = old.stability;
  const r = recall(old, at);
  let stability;
  if (at - old.at < DAY) {
    const gain = s ** -W[19] * Math.exp(W[17] * (grade - 3 + W[18]));
    stability = s * (heard ? Math.max(gain, 1) : gain);
  } else if (heard) {
    stability = s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * Math.expm1((1 - r) * W[10]));
  } else {
    const forgotten = W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]);
    stability = Math.min(forgotten, s / Math.exp(W[17] * W[18]));
  }
  const delta = -W[6] * (grade - 3) * (10 - d) / 9;
  const difficulty = W[7] * initialDifficulty(4) + (1 - W[7]) * (d + delta);
  return { at, stability: clamp(stability, 0.001, 36500), difficulty: clamp(difficulty, 1, 10) };
}

/** @param {number} value @param {number} low @param {number} high */
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** @param {Clip} clip */
export function visualStrength(clip) {
  switch (clip.visual) {
    case 'direct': return 0.42;
    case 'partial': return 0.24;
    case 'topic': case 'topic only': return 0.06;
    default: return 0;
  }
}

/**
 * Probability that the learner knows a word: its memory, else a beginner prior
 * from its frequency rank (even odds near rank 350), moved towards how it went
 * in other views.
 * @param {string} key @param {Map<string, Memory>} memory @param {number} now seconds @param {Knowledge} knowledge
 */
export function known(key, memory, now, { ranks, hints }) {
  const card = memory.get(key);
  if (card) return recall(card, now);
  const rank = ranks[key] ?? FALLBACK_RANK;
  const prior = 1 / (1 + Math.exp(Math.log(rank / 350) * 1.35));
  const hint = hints?.get(key);
  return hint === undefined ? prior : prior + (hint - prior) * 0.5;
}

/**
 * Predicted understanding of a clip from its words alone, by ear, and with the
 * picture.
 * @param {Clip} clip @param {(key: string) => number} p @param {number} listening
 * @returns {[number, number, number]}
 */
export function predict(clip, p, listening) {
  // Probability of knowing every word or needing to infer exactly one.
  let all = 1;
  let one = 0;
  for (const key of clip.words) {
    const known = p(key);
    one = one * known + all * (1 - known);
    all *= known;
  }
  const lexical = all + 0.7 * one;
  const rate = clip.text.split(/\s+/u).filter(Boolean).length / Math.max(clip.end - clip.start, 1 / 15);
  const load = Math.max(rate - 2, 0) * 0.065;
  const audio = clamp(lexical * clamp(0.9 + listening - load, 0.35, 1), 0, 1);
  const video = audio + (1 - audio) * visualStrength(clip);
  return [lexical, audio, video];
}

/**
 * Replays reviews into the listening offset, target word memories and when
 * each clip was last seen.
 * @param {Clip[]} clips @param {Review[]} reviews @param {Knowledge} knowledge
 */
export function replay(clips, reviews, knowledge) {
  const byId = new Map(clips.map(clip => [clip.id, clip]));
  /** @type {Map<string, Memory>} */
  const memory = new Map();
  /** @type {Map<string, number>} */
  const lastSeen = new Map();
  let listening = 0;
  let time = reviews.length ? reviews[0].at / 1000 : (knowledge.now ?? 0) / 1000;
  reviews.forEach((review, index) => {
    time = Math.max(time, review.at / 1000);
    lastSeen.set(review.clip, index);
    const clip = byId.get(review.clip);
    if (clip && !review.revealed && review.plays === 1) {
      const predicted = predict(clip, key => known(key, memory, time, knowledge), listening)[2];
      listening = clamp(listening + (review.grade / 2 - predicted) * 0.075, -0.45, 0.35);
    }
    const target = review.target ?? clip?.lemma;
    if (review.heard !== undefined && target) memory.set(target, remember(memory.get(target), time, review.heard));
  });
  return { memory, lastSeen, listening, time };
}

/**
 * The index of the next clip: one the learner should mostly follow with the
 * picture's help, with due words, a variation on the last clip's action by
 * another speaker, and not seen lately; none of the last RECENT while there
 * is another, and never the clip just played while there is another.
 * @param {Clip[]} clips @param {Review[]} reviews @param {Knowledge} knowledge
 * @param {{ skip?: Set<string> }} [options] skip: clips that cannot play here
 * @returns {number | undefined}
 */
export function pick(clips, reviews, knowledge, { skip = new Set() } = {}) {
  const { memory, lastSeen, listening, time } = replay(clips, reviews, knowledge);
  const now = Math.max(time, (knowledge.now ?? 0) / 1000);
  const previous = reviews.length ? clips.find(clip => clip.id === reviews[reviews.length - 1].clip) : undefined;
  const p = (/** @type {string} */ key) => known(key, memory, now, knowledge);
  const sinceSeen = (/** @type {Clip} */ clip) => {
    const seen = lastSeen.get(clip.id);
    return seen === undefined ? undefined : reviews.length - seen;
  };
  const playable = clips.filter(clip => !skip.has(clip.id));
  const rested = playable.filter(clip => !((sinceSeen(clip) ?? Infinity) <= RECENT));
  const room = rested.length ? RECENT : playable.length > 1 ? 1 : 0;
  /** @type {[number, number] | undefined} */
  let best;
  clips.forEach((clip, index) => {
    if (skip.has(clip.id)) return;
    const since = sinceSeen(clip);
    if (since !== undefined && since <= room) return;
    const [, heard, supported] = predict(clip, p, listening);
    const due = clip.words.filter(key => { const card = memory.get(key); return card && recall(card, now) < DUE; }).length;
    const targetCard = memory.get(clip.lemma);
    const targetDue = targetCard !== undefined && recall(targetCard, now) < DUE;
    const fresh = clip.words.filter(key => p(key) < 0.5).length;
    const variation = Boolean(previous?.group) && previous?.group === clip.group && previous?.channel !== clip.channel;
    const sameChannel = Boolean(previous?.channel) && previous?.channel === clip.channel;
    const score = -Math.abs(0.82 - supported) * 2.4 - Math.max(fresh - 1, 0) * 0.12
      + Math.min(due, 3) * 0.18
      + (targetDue ? 0.28 : 0)
      + (variation ? 0.2 : 0)
      - (sameChannel ? 0.2 : 0)
      + (supported >= 0.65 && heard >= 0.6 && variation ? 0.1 : 0)
      + (since === undefined ? 0.36 : -0.75 / since)
      + visualStrength(clip) * (reviews.length < 5 ? 0.65 : 0.18);
    if (!best || score > best[1]) best = [index, score];
  });
  return best?.[0];
}

/**
 * Whether to ask about the target word after this gist rating: every
 * CHECK_EVERY-th rating, when the clip was played once without its caption.
 * @param {number} rated ratings so far, this one included @param {{ plays: number, revealed: boolean }} review
 */
export const shouldCheck = (rated, { plays, revealed }) => rated % CHECK_EVERY === 0 && !revealed && plays === 1;

/**
 * Reviews from the view's learning events: a gist rating, followed perhaps by
 * a target check that completes it.
 * @param {{ at: string | number | Date, data?: unknown }[]} events @param {string} language
 * @returns {Review[]}
 */
export function reviewsFrom(events, language) {
  /** @type {Review[]} */
  const reviews = [];
  for (const { at, data } of events) {
    const entry = /** @type {Record<string, unknown>} */ (data ?? {});
    const time = new Date(at).getTime();
    if (entry.language !== language || typeof entry.clip !== 'string' || !Number.isFinite(time)) continue;
    if (entry.kind === 'gist' && [0, 1, 2].includes(/** @type {number} */ (entry.grade))) {
      reviews.push({
        clip: entry.clip, at: time, grade: /** @type {Grade} */ (entry.grade), plays: Number(entry.plays) || 0,
        revealed: entry.revealed === true, ...(typeof entry.target === 'string' ? { target: entry.target } : {}),
      });
    } else if (entry.kind === 'check' && typeof entry.heard === 'boolean') {
      const review = [...reviews].reverse().find(item => item.clip === entry.clip);
      if (review && review.heard === undefined) review.heard = entry.heard;
    }
  }
  return reviews;
}
