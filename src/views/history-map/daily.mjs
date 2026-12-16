// Today's challenge: five exercises from a few stories, the same for everyone,
// seeded by the day and never by history. It plays as a practice round that
// moves between stories, records one result and offers to share it.

import { history, learn, loadProblem } from 'theadoc';
import { playedDaily, seeded, shareButton, shareText, today } from 'theadoc/daily';
import { RECALLED } from './exercises.mjs';
import { dailyRound, dailyStories } from './practice.mjs';

/**
 * @typedef {import('./story.mjs').Lesson} Lesson
 * @typedef {import('./story.mjs').Story} Story
 * @typedef {import('./practice.mjs').Exercise & { story: string }} DailyExercise
 * @typedef {{ number: number, lessons: Map<string, Lesson>, home: { id: string, lesson: Lesson }, startedAt: number }} Daily
 */

const cell = (/** @type {number} */ score) => score >= RECALLED ? '🟩' : score > 0 ? '🟨' : '🟥';

/**
 * @param {{ button: HTMLButtonElement, problem: HTMLElement }} ui The button that
 *   starts it, and where a failed load is told.
 * @param {{
 *   lessons: import('theadoc').DatasetSlot, story: () => Story | undefined,
 *   useStory: (id: string, lesson: Lesson) => void,
 *   exercises: ReturnType<typeof import('./exercises.mjs').createExercises>,
 *   enterPractice: () => void, back: () => void,
 * }} inputs `useStory` puts a story on the map, `back` returns to exploring.
 */
export function createDaily(ui, { lessons, story, useStory, exercises, enterPractice, back }) {
  /** The daily being played. @type {Daily | undefined} */
  let daily;

  async function start() {
    const current = story();
    if (!current || daily) return;
    const home = { id: current.id, lesson: current.lesson };
    const { number, key } = today();
    const played = playedDaily(history(), number);
    if (played) { enterPractice(); showResult(played); return; }
    const random = seeded(`history-map/${key}`);
    const ids = dailyStories(lessons.options.map(option => option.id), random);
    ui.button.disabled = true;
    /** @type {DailyExercise[]} */
    let round;
    try {
      const loaded = await Promise.all(ids.map(async id => /** @type {Lesson} */ (id === home.id ? home.lesson
        : await (await lessons.load(id)).json('lesson.json'))));
      if (story()?.lesson !== home.lesson || daily) return;
      round = dailyRound({ stories: ids.map((id, i) => ({ id, stops: loaded[i].stops, entities: loaded[i].entities })), random });
      daily = { number, lessons: new Map(ids.map((id, i) => [id, loaded[i]])), home, startedAt: performance.now() };
    } catch (error) {
      console.warn(error);
      ui.problem.replaceChildren(loadProblem({ state: 'error', error: error instanceof Error ? error : new Error(String(error)), slot: lessons, id: ids[0], retry: () => void start() }, 'Could not load today’s challenge.'));
      return;
    } finally {
      ui.button.disabled = false;
    }
    const playing = daily;
    enterPractice();
    exercises.start(round, {
      daily: number,
      before(exercise) {
        const id = /** @type {DailyExercise} */ (exercise).story;
        if (id !== story()?.id) useStory(id, /** @type {Lesson} */ (playing.lessons.get(id)));
      },
    });
  }

  /** @param {import('theadoc/daily').DailyResult} result */
  function showResult(result) {
    const done = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Back to explore' });
    done.addEventListener('click', back);
    exercises.conclude(`${result.score} of ${result.max} right. ${result.cells}`, [
      shareButton(shareText({ title: 'History Map', ...result, slots: { lesson: daily?.home.id ?? story()?.id ?? '' } })), done,
    ], `Today's challenge #${result.number}`);
    done.focus();
  }

  return {
    start,
    /** Whether a daily is being played. */
    get active() { return Boolean(daily); },
    /** Records the finished daily and shows its result. @param {number[]} results 0 to 1 per exercise @param {unknown[]} round */
    finish(results, round) {
      if (!daily) return;
      /** @type {import('theadoc/daily').DailyResult} */
      const result = {
        number: daily.number, score: results.filter(score => score >= RECALLED).length, max: round.length,
        seconds: Math.round((performance.now() - daily.startedAt) / 100) / 10, cells: results.map(cell).join(''),
      };
      learn({ data: { daily: result } });
      showResult(result);
    },
    /** Leaves the daily, giving the story the learner had chosen before it. */
    end() {
      const home = daily?.home;
      daily = undefined;
      return home;
    },
  };
}
