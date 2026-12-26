// What a speech engine is given to say. Arabic is written without its short
// vowels, and an engine left to guess them reads Egyptian words as Standard
// Arabic, so they are spelled out here.

/** @typedef {import('../../../src/views/number-words/model.mjs').Entry} Entry */

/** @type {Record<string, Record<string, string>>} */
const vowelled = {
  arz: {
    0: 'صِفْر', 1: 'وَاحِد', 2: 'اِتْنِين', 3: 'تَلَاتَة', 4: 'أَرْبَعَة', 5: 'خَمْسَة', 6: 'سِتَّة', 7: 'سَبْعَة', 8: 'تَمَانْيَة', 9: 'تِسْعَة', 10: 'عَشَرَة',
    11: 'حِدَاشَر', 12: 'اِتْنَاشَر', 13: 'تَلَتَّاشَر', 14: 'أَرْبَعْتَاشَر', 15: 'خَمَسْتَاشَر', 16: 'سِتَّاشَر', 17: 'سَبَعْتَاشَر', 18: 'تَمَنْتَاشَر', 19: 'تِسَعْتَاشَر',
    20: 'عِشْرِين', 30: 'تَلَاتِين', 40: 'أَرْبِعِين', 50: 'خَمْسِين', 60: 'سِتِّين', 70: 'سَبْعِين', 80: 'تَمَانِين', 90: 'تِسْعِين', 100: 'مِيَّة', and: 'وِ',
  },
  arb: {
    0: 'صِفْر', 1: 'وَاحِد', 2: 'اِثْنَان', 3: 'ثَلَاثَة', 4: 'أَرْبَعَة', 5: 'خَمْسَة', 6: 'سِتَّة', 7: 'سَبْعَة', 8: 'ثَمَانِيَة', 9: 'تِسْعَة', 10: 'عَشَرَة',
    '1-teen': 'أَحَدَ', '2-teen': 'اِثْنَا', teens: 'عَشَر',
    20: 'عِشْرُون', 30: 'ثَلَاثُون', 40: 'أَرْبَعُون', 50: 'خَمْسُون', 60: 'سِتُّون', 70: 'سَبْعُون', 80: 'ثَمَانُون', 90: 'تِسْعُون', 100: 'مِائَة', and: 'وَ',
  },
};

/** @param {string} language @param {Entry} entry */
export function spoken(language, { text, tokens, rule }) {
  const words = vowelled[language];
  if (!words) return text;
  const said = tokens.map(({ part }) => {
    if (!words[part]) throw new Error(`No vowels for ${language} ${part}`);
    return words[part];
  });
  // Standard Arabic teens keep the ending of the unit: khamsata ʿashar.
  if (rule === 'teens' && said[0].endsWith('ة')) said[0] += 'َ';
  return said.join(' ').replace(/(^| )(وِ|وَ) /u, '$1$2');
}
