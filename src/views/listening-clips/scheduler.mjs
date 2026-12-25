// Chooses the next clip, and how much of the conversation around it to play.
// Ported from the HTC One X+ listening prototype (gallery/src/scheduler.rs,
// policy 4); pure, so it can be tested on fixed histories.
//
// Expressions make up most of the flow. A few are in play at a time and keep
// turning up in different clips; then they rest for a day or more. Clips that
// show an action come in between, and more often while things go badly. A
// target with drawn clips starts with those, step by step, and its natural
// clips wait for them.

/**
 * @typedef {'none' | 'little' | 'more'} Level how much of the conversation around the target plays
 * @typedef {{ level: Level, start: number, end: number, text: string, words: string[] }} Passage
 * @typedef {{
 *   id: string, lemma: string, passages: Passage[], channel?: string, visual?: string, clarity?: number, step?: number,
 * }} Clip
 *   visual: whether the picture shows an action; clarity: how well the scene shows
 *   what an expression means, 0 to 2; step: place among a target's drawn clips
 * @typedef {'skipped' | 'trashed' | 'missed' | 'partly' | 'understood'} Grade
 * @typedef {{ clip: string, at: number, grade: Grade, target?: string, level?: Level }} Review at in ms
 * @typedef {{ ranks: Record<string, number>, hints?: Map<string, number>, now: number }} Knowledge
 *   hints maps a word to the share of other views' scored events that went well; now in ms
 * @typedef {{ clip: number, passage: number }} Choice indexes
 * @typedef {{
 *   last: number, at: number, day: number, today: number, understoodToday: number, days: number, interval: number, missed: boolean,
 * }} Target
 *   last: index of the last review; day: when the current day of encounters began;
 *   days: how many there were; interval: days to wait after such a day
 */

const HOUR = 3600_000;
/** Before a clip, or another with the same words, may play again: a little less than a day. */
export const REST = 20 * HOUR;
/** A break this long starts a new session. */
const SESSION = HOUR / 2;
/** Clips between two encounters with a target. */
export const GAP = 6;
/** Encounters with a target in one day, each in a different clip. */
export const PER_DAY = 5;
/** Expressions in play on one day before another one joins. */
export const IN_PLAY = 5;
/** At least one clip in this many shows an action, as a breather. */
export const SCENE_EVERY = 4;
/** Days between encounters from which a target plays without its surroundings. */
const SETTLED = 7;
/** Plays after which a drawn clip counts as done even if it was missed every time. */
const STEP_PLAYS = 3;
const FALLBACK_RANK = 2500;
/** @type {Level[]} */
const LEVELS = ['none', 'little', 'more'];

/** Whether the picture shows the target, as in the action clips. @param {Clip} clip */
export const isScene = clip => clip.visual !== undefined && clip.visual !== 'none';

/** The words of a clip without case and punctuation: some videos share a sentence. @param {Clip} clip */
export const sentence = clip => clip.passages[0].text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');

/** The passage closest to the level wanted, preferring the shorter of two. @param {Clip} clip @param {Level} wanted */
export function nearest(clip, wanted) {
  let best = 0;
  let distance = Infinity;
  clip.passages.forEach(({ level }, index) => {
    const away = Math.abs(LEVELS.indexOf(level) - LEVELS.indexOf(wanted));
    if (away < distance) [best, distance] = [index, away];
  });
  return best;
}

/** A little of the surroundings, or none once the target has settled. @param {Target | undefined} target @returns {Level} */
export const levelFor = target => (target && target.interval >= SETTLED ? 'none' : 'little');

/** @param {Target} target @param {number} now */
const encountersToday = (target, now) => (now - target.day > REST ? 0 : target.today);

/** Understanding a target counts double, so that easy ones make room sooner. @param {Target} target @param {number} now */
function inPlay(target, now) {
  const today = encountersToday(target, now);
  return today > 0 && today + target.understoodToday < PER_DAY;
}

/** How much of the wait has passed; due from 1. @param {Target} target @param {number} now */
const ripeness = (target, now) => (now - target.at) / (target.interval * REST);

/** How much longer the next wait gets when a target returns after a long enough one. */
const GROWTH = { understood: 2.5, partly: 1.2, missed: 1, skipped: 1, trashed: 1 };

/**
 * A target after one more encounter.
 * @param {Target | undefined} previous @param {number} index @param {number} now @param {Grade} grade
 * @returns {Target}
 */
export function meet(previous, index, now, grade) {
  /** @type {Target} */
  const target = previous ? { ...previous }
    : { last: index, at: now, day: now, today: 0, understoodToday: 0, days: 1, interval: 1, missed: false };
  if (now - target.day > REST) {
    // Only a wait that was long enough says anything about the next one.
    if (ripeness(target, now) >= 1) target.interval *= GROWTH[grade];
    target.days += 1;
    target.day = now;
    target.today = target.understoodToday = 0;
  }
  target.missed = grade === 'missed';
  if (target.missed) target.interval = 1;
  // What hasn't landed after a few days gets a longer rest, so that the same
  // handful doesn't come back every day.
  const shortest = Math.min(1 + Math.floor(target.days / 3) * 2, 5);
  target.interval = Math.min(60, Math.max(shortest, target.interval));
  target.today += 1;
  if (grade === 'understood') target.understoodToday += 1;
  target.last = index;
  target.at = now;
  return target;
}

/** Replays the reviews. @param {Clip[]} clips @param {Review[]} reviews @param {number} wallClock */
export function replay(clips, reviews, wallClock) {
  const byId = new Map(clips.map(clip => [clip.id, clip]));
  /** @type {Map<string, Target>} */
  const targets = new Map();
  /** When each clip last played, and how often. @type {Map<string, { at: number, times: number }>} */
  const seen = new Map();
  /** Drawn clips that went well enough to go on to the next step. @type {Set<string>} */
  const landed = new Set();
  /** Clips that never play again. @type {Set<string>} */
  const trashed = new Set();
  /** When the words of a clip were last heard, in any clip. @type {Map<string, number>} */
  const sentences = new Map();
  /** How far each word is from being known, as a factor on the prior doubt. @type {Map<string, number>} */
  const doubt = new Map();
  let now = reviews[0]?.at ?? wallClock;
  reviews.forEach((review, index) => {
    now = Math.max(now, review.at);
    const times = (seen.get(review.clip)?.times ?? 0) + 1;
    seen.set(review.clip, { at: now, times });
    if (review.grade === 'trashed') {
      trashed.add(review.clip);
      landed.add(review.clip); // the next step needn't wait
      return;
    }
    if (review.grade === 'partly' || review.grade === 'understood' || times >= STEP_PLAYS) landed.add(review.clip);
    const clip = byId.get(review.clip);
    if (clip) {
      sentences.set(sentence(clip), now);
      const factor = review.grade === 'understood' ? 0.6 : review.grade === 'partly' ? 0.9 : 1;
      for (const word of clip.passages[nearest(clip, review.level ?? 'none')].words) {
        doubt.set(word, (doubt.get(word) ?? 1) * factor);
      }
    }
    const target = review.target ?? clip?.lemma;
    if (target) targets.set(target, meet(targets.get(target), index, now, review.grade));
  });
  return { targets, seen, landed, trashed, sentences, doubt, now: Math.max(now, wallClock) };
}

/**
 * Chance that a word is familiar: even odds near rank 350, moved halfway
 * towards how it went in other views, and more once it was heard in clips
 * that went well.
 * @param {string} word @param {Map<string, number>} doubt @param {Knowledge} knowledge
 */
export function familiar(word, doubt, { ranks, hints }) {
  let prior = 1 / (1 + Math.exp(Math.log((ranks[word] ?? FALLBACK_RANK) / 350) * 1.35));
  const hint = hints?.get(word);
  if (hint !== undefined) prior += (hint - prior) * 0.5;
  return 1 - (1 - prior) * (doubt.get(word) ?? 1);
}

/**
 * How gentle a passage is: familiar words, slow speech, not too long. This only
 * compares clips; it doesn't predict a rating.
 * @param {Clip} clip @param {Passage} passage @param {Map<string, number>} doubt @param {Knowledge} knowledge
 */
export function ease(clip, passage, doubt, knowledge) {
  let sum = 0;
  let known = 0;
  for (const word of passage.words) {
    // Names carry no meaning, and rare words more than articles.
    if (word === clip.lemma || /^\p{Lu}/u.test(word)) continue;
    const weight = 0.3 + Math.min(Math.log(1 + (knowledge.ranks[word] ?? FALLBACK_RANK) / 100), 3);
    sum += weight;
    known += weight * familiar(word, doubt, knowledge);
  }
  const seconds = passage.end - passage.start;
  const rate = passage.text.split(/\s+/u).filter(Boolean).length / seconds;
  return (sum ? known / sum : 1) - 0.15 * Math.max(rate - 2, 0) - 0.015 * Math.max(seconds - 6, 0);
}

/** Whether `a` comes before `b`, comparing item by item. @param {number[]} a @param {number[]} b */
function beats(a, b) {
  const at = a.findIndex((value, index) => value !== b[index]);
  return at >= 0 && a[at] > b[at];
}

/**
 * The next clip and passage; undefined only when nothing may play.
 * @param {Clip[]} all @param {Review[]} reviews @param {Knowledge} knowledge
 * @param {{ skip?: (clip: Clip) => boolean }} [options] skip: clips that cannot play now
 * @returns {Choice | undefined}
 */
export function pick(all, reviews, knowledge, { skip = () => false } = {}) {
  const state = replay(all, reviews, knowledge.now);
  const { now } = state;
  const byId = new Map(all.map(clip => [clip.id, clip]));
  const clips = all.flatMap((clip, index) => {
    if (state.trashed.has(clip.id) || skip(clip)) return [];
    const heard = state.seen.get(clip.id);
    const last = Math.max(heard?.at ?? -Infinity, state.sentences.get(sentence(clip)) ?? -Infinity);
    return [{ clip, index, heard, last, rested: now - last > REST }];
  });

  const recent = reviews.slice(-(SCENE_EVERY - 1)).reverse().map(review => {
    const clip = byId.get(review.clip);
    return clip !== undefined && isScene(clip);
  });
  const previous = reviews.length ? byId.get(reviews[reviews.length - 1].clip) : undefined;
  const opening = !reviews.length || now - reviews[reviews.length - 1].at > SESSION;
  const rough = !opening && reviews.slice(-4).filter(review => review.grade === 'missed').length >= 2;
  const wantScene = opening || (!recent[0] && (rough || !recent.includes(true)));

  // The step each target with drawn clips is at.
  /** @type {Map<string, number>} */
  const steps = new Map();
  for (const { clip } of clips) {
    if (clip.step !== undefined && !state.landed.has(clip.id)) {
      steps.set(clip.lemma, Math.min(clip.step, steps.get(clip.lemma) ?? Infinity));
    }
  }
  /** Whether the clip has to wait for an earlier step. @param {Clip} clip */
  const held = clip => {
    const open = steps.get(clip.lemma);
    return open !== undefined && (clip.step === undefined || clip.step > open);
  };
  const playable = new Set(clips.filter(({ clip, rested }) => rested && !isScene(clip) && !held(clip)).map(({ clip }) => clip.lemma));
  const room = [...state.targets].filter(([key, target]) => inPlay(target, now) && playable.has(key)).length < IN_PLAY;

  /** @type {{ merit: number[], choice: Choice } | undefined} */
  let best;
  for (const { clip, index, heard, last, rested } of clips) {
    const target = state.targets.get(clip.lemma);
    const passage = nearest(clip, levelFor(target));
    const spaced = !target || reviews.length - 1 - target.last >= GAP;
    let turn = 1;
    let waited = 0;
    if (clip.step !== undefined && clip.step === steps.get(clip.lemma) && spaced) turn = 5;
    else if (isScene(clip)) turn = spaced ? 1 : 0;
    else if (!target) turn = room ? 2 : 1;
    else if (!spaced) [turn, waited] = [0, reviews.length - target.last];
    // The clips decide between these, so that they don't come in rotation.
    else if (inPlay(target, now)) turn = 4;
    else {
      waited = ripeness(target, now);
      if (encountersToday(target, now) === 0 && waited >= 1 && room) turn = 3;
    }

    // Ease matters most at first, after a miss, and while things go badly.
    const settled = target ? Math.min(Math.log(target.interval) / Math.log(30), 1) : 0;
    const care = rough || target?.missed ? 2 : 1 - settled;
    let score = care * ease(clip, clip.passages[passage], state.doubt, knowledge);
    if (isScene(clip)) score += clip.visual === 'direct' ? 0.4 : clip.visual === 'partial' ? 0.2 : 0;
    else score += 0.5 * (clip.clarity ?? 0);
    // New clips first, and old ones only once they have faded.
    if (heard) score -= 0.6 * heard.times + Math.exp(-(now - heard.at) / (7 * 24 * HOUR));
    if (previous?.channel && previous.channel === clip.channel) score -= 0.2;

    // Compared in order: rested, not waiting for a step, the wanted kind, the
    // target's turn, how long it has waited, and the clip itself. With nothing
    // rested left, the clip heard longest ago.
    const merit = rested
      ? [1, Number(!held(clip)), Number(isScene(clip) === wantScene), turn, waited, score]
      : [0, 0, 0, 0, now - last, score];
    if (!best || beats(merit, best.merit)) best = { merit, choice: { clip: index, passage } };
  }
  return best?.choice;
}

/** @type {Grade[]} */
export const GRADES = ['missed', 'partly', 'understood'];

/**
 * Reviews from the view's learning events. Events of kind `check`, from when
 * the view asked about single words, are left out.
 * @param {{ at: string | number | Date, data?: unknown }[]} events @param {string} language
 * @returns {Review[]}
 */
export function reviewsFrom(events, language) {
  /** @type {Review[]} */
  let reviews = [];
  for (const { at, data } of events) {
    const entry = /** @type {Record<string, any>} */ (data ?? {});
    const time = new Date(at).getTime();
    if (entry.language !== language || !Number.isFinite(time)) continue;
    if (entry.kind === 'restore') {
      reviews = reviews.filter(review => review.grade !== 'trashed');
      continue;
    }
    const grade = entry.kind === 'gist' ? GRADES[entry.grade]
      : entry.kind === 'skip' ? 'skipped' : entry.kind === 'trash' ? 'trashed' : undefined;
    if (!grade || typeof entry.clip !== 'string') continue;
    reviews.push({
      clip: entry.clip, at: time, grade,
      ...(typeof entry.target === 'string' ? { target: entry.target } : {}),
      ...(LEVELS.includes(entry.level) ? { level: entry.level } : {}),
    });
  }
  return reviews;
}
