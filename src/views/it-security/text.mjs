// The little markup of cards and questions: `[[…]]` is a blank, `^{…}` a superscript.

/** @typedef {{ kind: 'text' | 'blank', text: string }} Part */

/** Splits a card into its text and its blanks. @param {string} source @returns {Part[]} */
export const parts = source => source.split(/\[\[(.+?)\]\]/u)
  .map((text, index) => /** @type {Part} */ ({ kind: index % 2 ? 'blank' : 'text', text })).filter(({ text }) => text);

/** Text with its superscripts raised. @param {string} source @returns {Node[]} */
export const raised = source => source.split(/\^\{(.+?)\}/u).map((text, index) => {
  if (index % 2 === 0) return document.createTextNode(text);
  const node = document.createElement('sup');
  node.textContent = text;
  return node;
});
