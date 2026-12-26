// What the browser checks share: the built site on a local server, a browser,
// and helpers to look at a learner's data.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { server } from '../../dev/serve.mjs';

const root = new URL('../../../', import.meta.url);
const dist = new URL('dist/', root);
// Software WebGL, so 3D views render the same on machines without a GPU.
const webgl = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: webgl } : { channel: 'chrome', args: webgl });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
export const origin = `http://127.0.0.1:${server.address().port}/`;
export const scratch = await mkdtemp(join(tmpdir(), 'theadoc-standalone-'));
let failures = 0;
export const failed = () => failures > 0;

/** Opens a page afresh, as a learner coming back later does: without the fragment a reload would keep. */
export async function revisit(page, url) {
  await page.goto('about:blank');
  await page.goto(url);
}

export async function check(name, run, { expectedErrors } = {}) {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, reducedMotion: 'reduce' });
  // No check depends on someone else's server: the exchange-rate service has nothing new, unless a check says otherwise.
  await context.route('https://api.frankfurter.dev/**', route => route.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }));
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(`${message.text()} ${message.location().url}`);
  });
  page.on('request', request => requests.push(request.url()));
  try {
    await run(page, { errors, requests });
    assert.deepEqual(errors.filter(error => !expectedErrors?.test(error) && !/^Permissions policy violation: focus-without-user-activation is not allowed in this document\. .*\/(history-map|world-map|tatoeba-reading|minimal-pairs-practice|number-words|currency-conversion)\/view\.html(?:\?lang=[\w-]+)?$/.test(error)), []);
    console.log(`✔ ${name}`);
  } catch (error) {
    failures++;
    console.error(`✖ ${name}\n  ${error.message.split('\n').join('\n  ')}`);
  } finally {
    await context.close();
  }
}

/** Answers the current world-map question correctly and returns its prompt. */
export async function answerWorldMap(frame) {
  const prompt = await frame.locator('#prompt').textContent();
  const buttons = frame.locator('#answers button');
  if (await buttons.first().textContent() === 'I have no idea') {
    await buttons.first().click();
    await frame.locator('path[fill="#3b82f6"]').first().dispatchEvent('click');
  } else {
    await buttons.nth(0).click();
    if (!(await buttons.nth(0).getAttribute('class'))?.includes('correct')) await buttons.nth(1).click();
  }
  await frame.locator('#answers button.correct, path[fill="#22c55e"]').first().waitFor();
  return prompt;
}

/** Every stored learning event. Also on a bare view page, whose policy allows no imports. */
export const readEvents = page => page.evaluate(() => new Promise((resolve, reject) => {
  const opening = indexedDB.open('theadoc-learning-events', 1);
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => {
    const reading = opening.result.transaction('events').objectStore('events').getAll();
    reading.onsuccess = () => resolve(reading.result);
  };
}));

/** Stores a learning event as if a view had recorded it. */
export const storeEvent = (page, event) => page.evaluate(async record => (await import('/storage.mjs')).saveEvent(record),
  { kind: 'learningEvent', id: randomUUID(), at: Date.now(), ...event });

export const viewFile = slug => join(fileURLToPath(dist), slug, 'view.html');

/** Copies a view's file out of the site, as a learner may, and gives its address. */
export async function copyOf(slug) {
  const copy = join(scratch, `${slug}.html`);
  await copyFile(viewFile(slug), copy);
  return pathToFileURL(copy).href;
}

/** The path of a dataset's published pack. */
export const pack = name => join(fileURLToPath(dist), 'datasets',
  readdirSync(new URL('datasets/', dist)).find(file => file.startsWith(name + '.')));

export async function close() {
  server.close();
  await browser.close();
  await rm(scratch, { recursive: true, force: true });
}
