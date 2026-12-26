// Writes the number-words datasets' numbers.json from languages.mjs:
//
//   node scripts/data/number-words/build.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { languages } from './languages.mjs';

/** One part or number per line. @param {import('./languages.mjs').NumberWords} data */
export function serialize({ parts, numbers }) {
  const lines = (/** @type {object[]} */ list) => list.map(item => `    ${JSON.stringify(item)}`).join(',\n');
  return `{\n  "parts": [\n${lines(parts)}\n  ],\n  "numbers": [\n${lines(numbers)}\n  ]\n}\n`;
}

/** @param {string} code */
export const fileOf = code => new URL(`../../../src/datasets/number-words-${code}/files/numbers.json`, import.meta.url);

if (import.meta.main) {
  for (const [code, build] of Object.entries(languages)) {
    await mkdir(new URL('./', fileOf(code)), { recursive: true });
    await writeFile(fileOf(code), serialize(build()));
  }
}
