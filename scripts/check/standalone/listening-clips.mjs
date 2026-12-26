// Listening clips: drawn clips from the pack and cuts from YouTube, one after the other.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, origin, readEvents, revisit } from './bench.mjs';

const clips = JSON.parse(readFileSync(new URL('../../../src/datasets/listening-clips-ita/files/clips.json', import.meta.url), 'utf8'));
const source = 'theadoc/listening-clips';
const url = `${origin}listening-clips/view.html`;
const shortest = clips.filter(clip => clip.file).sort((a, b) => a.passages[0].end - b.passages[0].end)[0];
const phase = (page, name) => page.locator(`#listening[data-phase="${name}"]`).waitFor({ timeout: 15_000 });
const own = async page => (await readEvents(page)).filter(event => event.source === source && event.data).map(event => event.data);
async function stored(page, count) {
  for (let tries = 0; tries < 100; tries++) {
    const events = await own(page);
    if (events.length >= count) return events;
    await page.waitForTimeout(50);
  }
  throw new Error(`Expected ${count} events`);
}

/** Stands in for YouTube's player: answers its protocol, with a clock that runs ten times as fast. */
const fakePlayer = `<!doctype html><script>
let time = 0, state = 2;
const say = message => parent.postMessage(JSON.stringify(message), '*');
const report = () => say({ event: 'infoDelivery', info: { currentTime: time, playerState: state } });
addEventListener('message', ({ data }) => {
  const { event, func, args } = JSON.parse(data);
  if (event === 'listening') say({ event: 'onReady' });
  if (func === 'seekTo') time = args[0];
  if (func === 'playVideo') state = 1;
  if (func === 'pauseVideo') state = 2;
  report();
});
setInterval(() => { if (state === 1) time += .5; report(); }, 50);
</script>`;
const fakeYouTube = page => page.context().route('https://www.youtube-nocookie.com/**',
  route => route.fulfill({ contentType: 'text/html', body: fakePlayer }));

await check('listening-clips: a drawn clip plays, pauses, ends and is rated', async page => {
  await fakeYouTube(page);
  await page.goto(`${url}#clip=${shortest.id}`);
  await phase(page, 'ready');
  // The video takes as much of the window as its shape allows.
  const box = await page.locator('#screen').boundingBox();
  assert.ok(Math.abs(box.width - 900) < 1 || Math.abs(box.height - 700) < 1);
  await page.locator('#middle').click();
  await phase(page, 'playing');
  await page.waitForTimeout(300);
  await page.locator('#middle').click();
  await phase(page, 'paused');
  const paused = await page.locator('video').evaluate(video => [video.paused, video.currentTime]);
  assert.ok(paused[0] && paused[1] > 0);
  assert.ok(await page.locator('#next').isVisible() && !await page.locator('#rate').isVisible());
  await page.locator('#middle').click();
  await phase(page, 'playing');
  assert.ok(await page.locator('video').evaluate(video => video.currentTime) >= paused[1], 'goes on where it stopped');
  await phase(page, 'ended');
  assert.ok(!await page.locator('#next').isVisible(), 'a clip that was heard gets a rating');
  await page.locator('#reveal').click();
  assert.equal(await page.locator('#caption').textContent(), shortest.passages[0].text);
  await page.getByRole('button', { name: 'Partly' }).click();
  const [event] = await stored(page, 1);
  assert.deepEqual(event, {
    kind: 'gist', language: 'ita', clip: shortest.id, target: shortest.lemma, level: 'none', grade: 1, plays: 1, revealed: true,
  });
});

await check('listening-clips: YouTube is contacted only after a tap, and stops at the end of the cut', async (page, { requests }) => {
  await fakeYouTube(page);
  const toYouTube = () => requests.filter(address => address.includes('youtube'));
  await page.goto(url);
  await phase(page, 'ready');
  await page.locator('#credit').waitFor();
  assert.deepEqual(toYouTube(), []);
  await page.keyboard.press('Space');
  await phase(page, 'ended');
  assert.equal(toYouTube().length, 1);
  await page.keyboard.press('1');
  const [event] = await stored(page, 1);
  assert.equal(event.grade, 2);
  assert.ok((await readEvents(page)).some(item => item.about.some(({ ref }) => ref.startsWith('ita-word:'))));
});

await check('listening-clips: without YouTube only drawn clips play, and removed ones can come back', async (page, { requests }) => {
  await page.goto(url);
  await phase(page, 'ready');
  await page.locator('.theadoc-settings-open').click();
  await page.locator('input[name="youtube"]').uncheck();
  await page.locator('.theadoc-settings-close').click();
  await page.locator('#listening[data-drawn][data-phase="ready"]').waitFor();
  await page.locator('#middle').click();
  await phase(page, 'playing');
  await page.locator('#middle').click();
  await page.locator('#remove').click();
  const [{ kind, clip }] = await stored(page, 1);
  assert.equal(kind, 'trash');
  await page.locator('#listening[data-drawn]').waitFor();
  assert.ok(clips.find(item => item.id === clip).file);
  // The choice and the removal are kept.
  await revisit(page, url);
  await page.locator('#listening[data-drawn][data-phase="ready"]').waitFor();
  await page.locator('.theadoc-settings-open').click();
  assert.ok(!await page.locator('input[name="youtube"]').isChecked());
  await page.getByRole('button', { name: 'Bring back 1 removed clip' }).click();
  assert.ok(!await page.locator('[data-restore]').isVisible());
  assert.equal(requests.filter(address => address.includes('youtube')).length, 0);
});

await check('listening-clips: a skipped clip is not rated, and a clip YouTube refuses gives way', async page => {
  let refuse = true;
  await page.context().route('https://www.youtube-nocookie.com/**', route => {
    const body = refuse ? fakePlayer.replace("{ event: 'onReady' }", "{ event: 'onError', info: 150 }") : fakePlayer;
    refuse = false;
    return route.fulfill({ contentType: 'text/html', body });
  });
  await page.goto(url);
  await phase(page, 'ready');
  const first = await page.locator('#credit').textContent();
  await page.locator('#middle').click();
  await phase(page, 'playing');
  await page.locator('#middle').click();
  await phase(page, 'paused');
  assert.notEqual(await page.locator('#credit').textContent(), first);
  await page.locator('#next').click();
  const [event] = await stored(page, 1);
  assert.equal(event.kind, 'skip');
});
