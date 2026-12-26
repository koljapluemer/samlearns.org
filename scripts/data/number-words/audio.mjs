// Makes the number-audio datasets, one clip per number and voice:
//
//   node scripts/data/number-words/audio.mjs [language…] [--again arz/hanafi/35,arz/hanafi/36]
//
// Italian comes from Wikimedia Commons, the others are spoken by ElevenLabs,
// which needs ELEVENLABS_API_KEY in .env. Clips that exist are kept; --again
// makes a new take of some. Raw downloads are cached in the system's temporary
// folder, so cutting them again costs nothing. Needs ffmpeg.
// Then check what the clips say with check-audio.py.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { languages } from './languages.mjs';
import { spoken } from './spoken.mjs';

const run = promisify(execFile);
const sleep = (/** @type {number} */ ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * By language: a Commons speaker, or ElevenLabs voices native to it. Multilingual v2 is
 * the steadiest on single Arabic words (v3 drags some out to seconds) but has no
 * Vietnamese. There Flash v2.5 is clear, but gets some tones wrong: a lone bốn falls, and
 * mốt becomes một. v3 has those right but slurs mươi, so it says only what Flash cannot.
 */
export const sources = {
  vie: { model: 'eleven_flash_v2_5', code: 'vi', stability: 0.8, speed: 0.85,
    /** @param {number} n */ instead: n => n <= 10 || n > 20 && n % 10 === 1 ? { model: 'eleven_v3', stability: 0.5, speed: 1 } : {},
    voices: { 'mai-anh': 'Hq7udsaTAvCBrAg8DSP2', nam: 'SdmGnkViMeeyj8437zXa' } },
  arz: { model: 'eleven_multilingual_v2', stability: 0.8, speed: 1, voices: { ghozlan: 'xPcC3nehhziQaOrIeAwv', hanafi: 'DWMVT5WflKt0P8OPpIrY' } },
  arb: { model: 'eleven_multilingual_v2', stability: 0.8, speed: 1, voices: { asmaa: 'qi4PkV9c01kb869Vh7Su', rawi: 'F2jHHIMyJTh1pdwoLzNQ' } },
  ita: { commons: 'LL-Q652 (ita)-XANA000', voices: { xana000: '' } },
};

/** @param {string} url @param {RequestInit} options */
async function download(url, options) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) }).catch(error => /** @type {Error} */ (error));
    if (response instanceof Response) {
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      // 409: ElevenLabs is still adding the voice to the account.
      if (![409, 429, 500, 502, 503].includes(response.status) || attempt >= 4) throw new Error(`${response.status} ${(await response.text()).slice(0, 300)}`);
      const wait = Number(response.headers.get('retry-after')) || 2 ** attempt;
      if (wait > 60) console.log(`asked to wait ${wait} s`);
      await sleep(wait * 1000);
    } else if (attempt >= 4) throw response;
    else await sleep(2 ** attempt * 1000);
  }
}

/** @param {keyof typeof sources} language @param {string} voice @param {import('../../../src/views/number-words/model.mjs').Entry} entry */
function fetchRaw(language, voice, entry) {
  const source = sources[language];
  if ('commons' in source) {
    // Commons files a recording by the hash of its name.
    const name = `${source.commons}-${entry.text}.wav`.replaceAll(' ', '_').normalize('NFC');
    const hash = createHash('md5').update(name).digest('hex');
    return download(`https://upload.wikimedia.org/wikipedia/commons/${hash[0]}/${hash.slice(0, 2)}/${encodeURIComponent(name)}`,
      { headers: { 'User-Agent': 'number-audio-build/1.0' } });
  }
  const how = { ...source, ...'instead' in source && source.instead(entry.n) };
  return download(`https://api.elevenlabs.io/v1/text-to-speech/${/** @type {Record<string, string>} */ (source.voices)[voice]}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({
      // Without the full stop a voice may go on babbling after the word.
      text: `${spoken(language, entry)}.`, model_id: how.model, ...'code' in source && { language_code: source.code }, seed: Math.floor(Math.random() * 2 ** 32),
      // Steady rather than expressive: these are single words.
      voice_settings: { stability: how.stability, similarity_boost: 0.75, speed: how.speed },
    }),
  });
}

/** Cuts the silence around the word, evens out the level and encodes. @param {string} raw @param {string} target */
async function cut(raw, target) {
  const edge = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05';
  // Loudness needs longer audio than a word, so the peak is evened out instead.
  const trimmed = ['highpass=f=60', edge, 'areverse', edge, 'areverse'].join(',');
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-i', raw, '-af', `${trimmed},volumedetect`, '-f', 'null', '-']);
  const peak = Number(/max_volume: (-?[\d.]+) dB/u.exec(stderr)?.[1]);
  if (!Number.isFinite(peak)) throw new Error(`${raw} is silent`);
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af', `${trimmed},volume=${(-2 - peak).toFixed(1)}dB,apad=pad_dur=0.1`,
    '-ac', '1', '-ar', '44100', '-b:a', '64k', '-map_metadata', '-1', `${target}.part.mp3`]);
  await rename(`${target}.part.mp3`, target);
}

if (import.meta.main) {
  const env = new URL('../../../.env', import.meta.url);
  if (existsSync(env)) process.loadEnvFile(fileURLToPath(env));
  const { values: { again = '' }, positionals: wanted } = parseArgs({ allowPositionals: true, options: { again: { type: 'string' } } });
  const redo = new Set(again.split(',').filter(Boolean));
  await Promise.all(/** @type {(keyof typeof sources)[]} */ (Object.keys(sources)).filter(code => !wanted.length || wanted.includes(code)).map(async language => {
    const source = sources[language];
    const files = fileURLToPath(new URL(`../../../src/datasets/number-audio-${language}/files/`, import.meta.url));
    const voices = Object.keys(source.voices);
    let made = 0;
    for (const voice of voices) {
      const cache = join(tmpdir(), 'number-audio', language, voice);
      await mkdir(cache, { recursive: true });
      await mkdir(join(files, 'audio', voice), { recursive: true });
      for (const { n } of languages[language]().numbers) {
        if (!redo.has(`${language}/${voice}/${n}`)) continue;
        await rm(join(cache, `${n}.mp3`), { force: true });
        await rm(join(files, 'audio', voice, `${n}.mp3`), { force: true });
      }
      const waiting = languages[language]().numbers.filter(({ n }) => !existsSync(join(files, 'audio', voice, `${n}.mp3`)));
      const make = async (/** @type {typeof waiting[number]} */ entry) => {
        const raw = join(cache, `${entry.n}.${'commons' in source ? 'wav' : 'mp3'}`);
        if (!existsSync(raw)) await writeFile(raw, await fetchRaw(language, voice, entry));
        await cut(raw, join(files, 'audio', voice, `${entry.n}.mp3`));
        made++;
      };
      // The first alone: it adds the voice to the account.
      const first = waiting.shift();
      if (first) await make(first);
      // Commons asks for one download at a time, and unhurried.
      const commons = 'commons' in source;
      await Promise.all(Array.from({ length: commons ? 1 : 2 }, async () => {
        for (let entry; (entry = waiting.shift());) {
          await make(entry);
          if (commons) await sleep(1500);
        }
      }));
    }
    await writeFile(join(files, 'voices.json'), `${JSON.stringify({ voices })}\n`);
    console.log(`${language}: ${made} clips made`);
  }));
}
