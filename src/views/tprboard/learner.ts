// The learner model, rebuilt on every round from the view's own learning
// events. Pure, so Node tests can replay fixed histories.
import { retrievability, review } from 'theadoc/srs'
import type { Card } from 'theadoc/srs'
import type { RoundOutcome } from './types.ts'

/** What a completed round records in its learning event's `data`. */
export type RoundData = {
  language: string
  task: string
  text: number
  difficulty: number
}

export type Sentence = {
  card: Card
  taskKey: string
  textIndex: number
}

export type LastRound = {
  languageCode: string
  difficulty: number
  outcome: RoundOutcome
}

export type Learner = {
  /** One FSRS card per formulation, keyed `<task key>:<text index>`. */
  sentences: Map<string, Sentence>
  /** Objects the learner has acted on in any task. */
  seenObjects: Set<string>
  lastRound: LastRound | null
}

type Event = { at: number, score?: number, data?: unknown }

export const sentenceKey = (taskKey: string, textIndex: number) => `${taskKey}:${textIndex}`

/**
 * A task key's source and target objects. Keys are `<source>_<verb>_<target>`
 * and object names hold no underscore (see createRelationshipIndex).
 */
export function taskObjects(taskKey: string): [string, string] {
  return [taskKey.slice(0, taskKey.indexOf('_')), taskKey.slice(taskKey.lastIndexOf('_') + 1)]
}

export const emptyLearner = (): Learner => ({ sentences: new Map(), seenObjects: new Set(), lastRound: null })

function roundData(data: unknown, language: string): RoundData | null {
  const round = data as Partial<RoundData> | undefined
  return round?.language === language && typeof round.task === 'string' && round.task.includes('_')
    && Number.isInteger(round.text) && typeof round.difficulty === 'number'
    ? round as RoundData : null
}

/** Reviews one round's sentence: right is Good, wrong Again. */
function reviewRound(learner: Learner, taskKey: string, textIndex: number, at: number, outcome: RoundOutcome) {
  const key = sentenceKey(taskKey, textIndex)
  const cards = new Map<string, Card>()
  const known = learner.sentences.get(key)
  if (known) cards.set(key, known.card)
  // Seeded cards can be newer than an event; FSRS needs time to move forward.
  const date = new Date(Math.max(at, known?.card.last_review?.getTime() ?? -Infinity))
  review(cards, key, date, outcome === 'correct' ? 1 : -2)
  learner.sentences.set(key, { card: cards.get(key) as Card, taskKey, textIndex })
  for (const name of taskObjects(taskKey)) learner.seenObjects.add(name)
}

/**
 * Replays this language's rounds onto `seed`. Events without round data,
 * such as those recorded before rounds carried any, are skipped.
 */
export function replay(events: readonly Event[], language: string, seed: Learner = emptyLearner()): Learner {
  const learner: Learner = {
    sentences: new Map(seed.sentences), seenObjects: new Set(seed.seenObjects), lastRound: seed.lastRound,
  }
  for (const { at, score, data } of events) {
    const round = roundData(data, language)
    if (!round || score === undefined) continue
    const outcome: RoundOutcome = score > 0 ? 'correct' : 'wrong'
    reviewRound(learner, round.task, round.text, at, outcome)
    learner.lastRound = { languageCode: language, difficulty: round.difficulty, outcome }
  }
  return learner
}

/** The probability of recalling a sentence at `now` in milliseconds. */
export const recall = (sentence: Sentence, now: number) => retrievability(sentence.card, new Date(now))

// --- Progress kept before rounds were learning events -----------------------
// Until 2026-12 the view kept an Ebisu model per sentence and object in the
// preference `learning/<language>`. It is read once per replay and never
// written again. Each sentence becomes a card reviewed once at its last review,
// Good when it was more often right than wrong.

type StoredRecord = { correctCount: number, incorrectCount: number, lastReviewedAt: number }
type StoredLearning = {
  objects?: (StoredRecord & { objectName: string })[]
  sentences?: (StoredRecord & { taskKey: string, textIndex: number })[]
  progress?: { languageCode: string, lastBoardDifficulty: number, lastOutcome: RoundOutcome }
}

export function seedFromStored(stored: unknown, language: string): Learner {
  const learner = emptyLearner()
  const saved = stored as StoredLearning | undefined
  if (!saved || typeof saved !== 'object') return learner
  const sentences = [...saved.sentences ?? []].sort((a, b) => a.lastReviewedAt - b.lastReviewedAt)
  for (const { taskKey, textIndex, correctCount, incorrectCount, lastReviewedAt } of sentences) {
    if (typeof taskKey !== 'string' || !Number.isInteger(textIndex) || !Number.isFinite(lastReviewedAt)) continue
    reviewRound(learner, taskKey, textIndex, lastReviewedAt, correctCount >= incorrectCount ? 'correct' : 'wrong')
  }
  for (const { objectName } of saved.objects ?? []) if (typeof objectName === 'string') learner.seenObjects.add(objectName)
  const progress = saved.progress
  if (progress && typeof progress.lastBoardDifficulty === 'number') {
    learner.lastRound = { languageCode: language, difficulty: progress.lastBoardDifficulty, outcome: progress.lastOutcome }
  }
  return learner
}
