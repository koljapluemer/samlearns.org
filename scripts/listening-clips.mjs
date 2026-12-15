// Imports the Italian listening clips of the HTC One X+ prototype
// (slop-on-hardware/htc-one-x-plus-comprehensible-input) as the
// listening-clips-ita-drafts dataset. listening-clips-ita derives the reviewed
// clips from it.
//
//   node scripts/listening-clips.mjs ~/GITHUB/slop-on-hardware/htc-one-x-plus-comprehensible-input/content
//
// The clips play from YouTube, so only the source video, the reviewed cut and
// what is said are kept. Clips the clip finder drafted and nobody reviewed
// yet (files named finder-*) are marked `draft`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const content = process.argv[2];
if (!content) throw new Error('Usage: node scripts/listening-clips.mjs <content directory of the prototype>');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const out = new URL('../src/datasets/listening-clips-ita-drafts/files/', import.meta.url);

const manifest = await json(join(content, 'pilot-review/starter-clips.json'));
const words = await json(join(content, 'clip-flemmas.json'));
const tatoeba = new URL('../src/datasets/tatoeba-ita/files/', import.meta.url);
/** @type {[string, string][]} */
const flemmas = await json(new URL('flemmas.json', tatoeba));
const { rank } = await json(new URL('freq.json', tatoeba));
const ranks = new Map(flemmas.map(([key], index) => [key, rank[index]]));

const clips = manifest.map(clip => {
  const keys = words[clip.file];
  if (!keys?.length) throw new Error(`No flemmas for ${clip.file}`);
  if (!(clip.end > clip.start)) throw new Error(`Empty cut in ${clip.file}`);
  return {
    id: `${clip.video_id}-${clip.start}`,
    video: clip.video_id,
    start: clip.start,
    end: clip.end,
    match: clip.match_start,
    title: clip.title,
    channel: clip.channel,
    text: clip.context,
    lemma: clip.lemma,
    form: clip.form,
    words: keys,
    group: clip.group,
    setting: clip.setting ?? null,
    visual: clip.visual_support,
    evidence: clip.visual_evidence,
    ...(clip.file.startsWith('finder-') ? { draft: true } : {}),
  };
});
const used = [...new Set(clips.flatMap(clip => clip.words))].sort();
const clipRanks = Object.fromEntries(used.filter(key => ranks.has(key)).map(key => [key, ranks.get(key)]));

await mkdir(out, { recursive: true });
await writeFile(new URL('clips.json', out), JSON.stringify(clips, null, 1) + '\n');
await writeFile(new URL('ranks.json', out), JSON.stringify(clipRanks) + '\n');
console.log(`${clips.length} clips (${clips.filter(clip => clip.draft).length} drafts), ${used.length} words, ${Object.keys(clipRanks).length} ranked`);
