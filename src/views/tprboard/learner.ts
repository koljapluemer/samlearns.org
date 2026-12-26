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
  review(cards, key, new Date(at), outcome === 'correct' ? 1 : -2)
  learner.sentences.set(key, { card: cards.get(key) as Card, taskKey, textIndex })
  for (const name of taskObjects(taskKey)) learner.seenObjects.add(name)
}

/** Replays this language's rounds. Events without round data are skipped. */
export function replay(events: readonly Event[], language: string): Learner {
  const learner = emptyLearner()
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
