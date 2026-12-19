import { toIso3 } from 'theadoc/i18n';

/**
 * The translation languages a target language offers, and the one to select:
 * the first of `preferences` on offer (a link, the learner's earlier choice),
 * else the first of the learner's `languages` (BCP 47, as the site knows
 * them) that has translations, else the first of `rest`, else the first offered.
 * @template {{ id: string }} T
 * @param {string[]} learners
 * @param {T[]} packs
 * @param {string[]} preferences
 * @param {string[]} [languages]
 * @param {string[]} [rest]
 */
export function translationChoices(learners, packs, preferences, languages = [], rest = []) {
  const options = packs.filter(pack => learners.some(code => pack.id === `tatoeba-gloss-${code}`));
  const wanted = [...preferences, ...languages.map(tag => `tatoeba-gloss-${toIso3(tag)}`), ...rest];
  const selected = wanted.find(id => options.some(option => option.id === id)) ?? options[0]?.id;
  return { options, selected };
}
