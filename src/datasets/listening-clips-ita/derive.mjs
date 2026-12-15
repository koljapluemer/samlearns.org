// The reviewed clips of meta.from, with the ranks of their words.
const json = bytes => JSON.parse(new TextDecoder().decode(bytes));
const encode = value => new TextEncoder().encode(JSON.stringify(value));

export default async function deriveReviewed({ dataset, files }) {
  const source = await files(dataset.meta.from);
  const clips = json(source.get('clips.json')).filter(clip => !clip.draft);
  const used = new Set(clips.flatMap(clip => clip.words));
  const ranks = Object.fromEntries(Object.entries(json(source.get('ranks.json'))).filter(([key]) => used.has(key)));
  return new Map([['clips.json', encode(clips)], ['ranks.json', encode(ranks)]]);
}
