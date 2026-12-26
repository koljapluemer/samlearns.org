// Imports the Italian listening clips of the HTC One X+ prototype
// (slop-on-hardware/htc-one-x-plus-comprehensible-input) as the
// listening-clips-ita dataset. Needs FFmpeg.
//
//   node scripts/data/listening-clips.mjs ~/GITHUB/slop-on-hardware/htc-one-x-plus-comprehensible-input/content
//
// Takes the pools of the prototype's pack (content/pack.py): clips that show an
// action, expressions with the conversation around them, and drawn clips. The
// first two play from YouTube, so only their source, cuts, words and a tiny
// still are kept. Drawn clips come along as videos, their sound levelled.
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const content = process.argv[2];
if (!content) throw new Error('Usage: node scripts/data/listening-clips.mjs <content directory of the prototype>');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const review = name => join(content, 'pilot-review', name);
const out = new URL('../../src/datasets/listening-clips-ita/files/', import.meta.url);

/** As in pack.py: -16 LUFS, near-silent clips raised by at most 24 dB, peaks below -1.5 dBFS. */
const LOUDNESS = -16;
const MAX_GAIN = 24;
const PEAK = 0.84;
/** The longer side of a still in pixels; it only ever shows blurred. */
const STILL = 32;

const [starters, expressions, contexts, drawn, words, clarity] = await Promise.all([
  json(review('starter-clips.json')), json(review('expression-clips.json')), json(review('expression-context.json')),
  json(review('drawn-clips.json')), json(join(content, 'clip-flemmas.json')), json(join(content, 'clip-clarity.json')),
]);
const tatoeba = new URL('../../src/datasets/tatoeba-ita/files/', import.meta.url);
/** @type {[string, string][]} */
const flemmas = await json(new URL('flemmas.json', tatoeba));
const { rank } = await json(new URL('freq.json', tatoeba));
const ranks = new Map(flemmas.map(([key], index) => [key, rank[index]]));
const wider = new Map(contexts.map(row => [row.clip, row]));

const seconds = value => Math.round(value * 1000) / 1000;
/** The words of a passage. Expression keys such as `ecco_fatto` name a target, not a word. */
function wordsOf(key) {
  if (!words[key]) throw new Error(`No flemmas for ${key}`);
  return words[key].filter(word => !word.includes('_'));
}
async function probe(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=width,height:format=duration', '-of', 'json', file]);
  const { streams: [{ width, height }], format } = JSON.parse(stdout);
  return { ratio: Math.round(width / height * 1000) / 1000, duration: Number(format.duration) };
}
/** A tiny picture of the moment, as base64 WebP. */
async function still(file, at) {
  const { stdout } = await run('ffmpeg', ['-nostdin', '-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1',
    '-vf', `scale=${STILL}:${STILL}:force_original_aspect_ratio=decrease:flags=area`, '-c:v', 'libwebp', '-quality', '60', '-f', 'webp', '-'],
  { encoding: 'buffer' });
  if (!stdout.length) throw new Error(`No still of ${file}`);
  return stdout.toString('base64');
}
async function level(file, target) {
  const { stderr } = await run('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-i', file, '-vn',
    '-af', 'aformat=sample_rates=48000:channel_layouts=stereo,ebur128', '-f', 'null', '-'], { maxBuffer: 2 ** 26 });
  const measured = Number([...stderr.matchAll(/^\s+I:\s+(\S+) LUFS/gmu)].at(-1)?.[1]);
  const gain = measured > -70 ? Math.min(LOUDNESS - measured, MAX_GAIN) : 0;
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', file, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '64k', '-af', `aformat=sample_fmts=dbl,volume=${gain.toFixed(2)}dB:precision=double,`
      + `alimiter=limit=${PEAK}:attack=5:release=50:level=0:latency=1`,
    '-map_metadata', '-1', '-movflags', '+faststart', target]);
}

const natural = clip => ({ video: clip.video_id, title: clip.title, channel: clip.channel });

async function starter(clip) {
  const file = review(clip.file);
  const { ratio } = await probe(file);
  return {
    clip: {
      id: `${clip.video_id}-${clip.start}`, lemma: clip.lemma, ...natural(clip), ratio, visual: clip.visual_support,
      passages: [{ level: 'none', start: clip.start, end: clip.end, text: clip.context, words: wordsOf(clip.file) }],
    },
    still: await still(file, 0),
    note: { form: clip.form, group: clip.group, match: clip.match_start, setting: clip.setting, evidence: clip.visual_evidence },
  };
}

async function expression(clip) {
  const context = wider.get(clip.file);
  const file = review(context?.file ?? clip.file);
  const passages = context
    ? ['none', 'little', 'more'].filter(name => context.ranges[name]).map(name => ({
      level: name,
      start: seconds(context.start + context.ranges[name][0]), end: seconds(context.start + context.ranges[name][1]),
      text: context.context[name], words: wordsOf(name === 'none' ? clip.file : `${context.file}#${name}`),
    }))
    : [{ level: 'none', start: clip.start, end: clip.end, text: clip.context, words: wordsOf(clip.file) }];
  // The still is of the passage a new target starts with.
  const first = context ? (context.ranges.little ?? context.ranges.none)[0] : 0;
  const { ratio } = await probe(file);
  return {
    clip: { id: `${clip.video_id}-${clip.start}`, lemma: clip.lemma, ...natural(clip), ratio, clarity: clarity[clip.file], passages },
    still: await still(file, first),
    note: { form: clip.form, match: clip.match_start, gloss: clip.gloss, scene: context?.note },
  };
}

async function drawing(clip) {
  const file = review(clip.file);
  const [{ ratio, duration }, picture] = await Promise.all([
    probe(file), still(file, 0), level(file, fileURLToPath(new URL(`drawn/${clip.file}`, out))),
  ]);
  return {
    clip: {
      id: basename(clip.file, '.mp4'), lemma: clip.lemma, file: `drawn/${clip.file}`, ratio, clarity: 2, step: clip.step,
      passages: [{ level: 'none', start: 0, end: seconds(duration), text: clip.context, words: wordsOf(clip.file) }],
    },
    still: picture,
    note: { style: clip.style, voice: clip.voice, flow: clip.flow },
  };
}

await rm(out, { recursive: true, force: true });
await mkdir(new URL('drawn/', out), { recursive: true });
const jobs = [
  ...starters.map(clip => () => starter(clip)),
  ...expressions.map(clip => () => expression(clip)),
  ...drawn.map(clip => () => drawing(clip)),
];
const done = new Array(jobs.length);
let cursor = 0;
await Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 3)) }, async () => {
  while (cursor < jobs.length) {
    const index = cursor++;
    done[index] = await jobs[index]();
  }
}));

const ids = new Set(done.map(({ clip }) => clip.id));
if (ids.size !== done.length) throw new Error('Two clips share an id');
const used = [...new Set(done.flatMap(({ clip }) => clip.passages.flatMap(passage => passage.words)))].sort();
const clipRanks = Object.fromEntries(used.filter(key => ranks.has(key)).map(key => [key, ranks.get(key)]));
/** One item a line, to keep diffs readable. */
const lines = items => `[\n${items.map(item => JSON.stringify(item)).join(',\n')}\n]\n`;
const table = pick => `{\n${done.map(item => `${JSON.stringify(item.clip.id)}:${JSON.stringify(pick(item))}`).join(',\n')}\n}\n`;
await Promise.all([
  writeFile(new URL('clips.json', out), lines(done.map(({ clip }) => clip))),
  writeFile(new URL('stills.json', out), table(item => item.still)),
  writeFile(new URL('notes.json', out), table(item => item.note)),
  writeFile(new URL('ranks.json', out), JSON.stringify(clipRanks) + '\n'),
]);
console.log(`${starters.length} action, ${expressions.length} expression and ${drawn.length} drawn clips; `
  + `${used.length} words, ${Object.keys(clipRanks).length} ranked`);
