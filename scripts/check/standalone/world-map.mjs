// World map, and opening dataset packs.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activityFrame } from '../../build/activity-frame.mjs';
import { bundleActivity } from '../../build/activity-libraries.mjs';
import { answerWorldMap, check, copyOf, origin, pack, scratch, viewFile } from './bench.mjs';

await check('world map retains a user zoom across fullscreen', async page => {
  await page.goto(`${origin}world-map/`);
  const frame = page.frameLocator('#activity iframe');
  await frame.locator('[data-theadoc-setup] form button').click();
  const map = frame.locator('#map svg');
  const scale = () => map.evaluate(element => element.__zoom.k);
  await frame.locator('#map svg path').first().waitFor({ state: 'attached' });
  const before = await scale();
  await frame.locator('#zoom-in').click();
  const zoomed = await map.evaluate(async element => {
    const deadline = performance.now() + 5000;
    while (element.__transition && performance.now() < deadline) {
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (element.__transition) throw Error('Map zoom did not settle');
    return element.__zoom.k;
  });
  assert.ok(zoomed > before);
  await page.locator('#menu-open').click();
  await page.locator('#fullscreen-toggle').click();
  await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
  assert.equal(await scale(), zoomed);
  await page.locator('#menu-open').click();
  await page.locator('#fullscreen-toggle').click();
  await page.waitForFunction(() => !document.fullscreenElement);
  assert.equal(await scale(), zoomed);
});

await check('world-map: illustrated setup fits mobile and supports arrow-key selection', async page => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${origin}world-map/view.html`);
  const setup = page.locator('[data-theadoc-setup][open]');
  const world = setup.locator('input[value=world-countries]');
  await world.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await setup.locator('input:checked').inputValue(), 'africa-countries');
  assert.equal(await setup.locator('.theadoc-choice-card svg').count(), 2);
  assert.ok(await setup.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth));
  await setup.locator('button[type=submit]').first().click();
  await page.locator('#answers button').first().waitFor();
});

await check('world-map: a wrong click names and marks the clicked country', async page => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${origin}world-map/view.html#map=africa-countries`);
  await page.locator('#answers button').first().waitFor();
  await page.locator('#daily').click();
  const prompt = await page.locator('#prompt').textContent();
  const name = await page.locator('#map svg').evaluate((svg, text) => {
    const path = [...svg.querySelectorAll('path')].find(({ __data__: country }) =>
      ['Algeria', 'Sudan'].includes(country?.properties?.name) && !text.includes(country.properties.name));
    path.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return path.__data__.properties.name;
  }, prompt);
  assert.equal(await page.locator('#miss').textContent(), `You clicked ${name}`);
  assert.equal(await page.locator('path[fill="#dc2626"]').evaluate(path => path.__data__.properties.name), name);
  const instruction = await page.locator('#prompt').boundingBox();
  const banner = await page.locator('#miss').boundingBox();
  assert.ok(banner.y >= instruction.y + instruction.height, 'the banner is under the instruction');
  await page.locator('path[fill="#3b82f6"]').dispatchEvent('click');
  await page.locator('path[fill="#22c55e"]').waitFor();
  assert.equal(await page.locator('#miss').textContent(), '');
  assert.equal(await page.locator('path[fill="#dc2626"]').count(), 0);
});

await check('world-map: a copied view.html works offline on its inline dataset', async (page, { requests }) => {
  await page.goto(`${await copyOf('world-map')}#map=africa-countries`);
  await page.locator('#answers button').first().waitFor();
  assert.equal(await page.locator('[data-theadoc-setup] input:checked').inputValue(), 'africa-countries');
  await answerWorldMap(page);
  const network = requests.filter(url => !/^(file|data|blob):/.test(url));
  assert.deepEqual(network, [], 'no network requests');
});

await check('world-map: a copied view.html asks for data it cannot reach, and opens its pack file', async page => {
  await page.goto(await copyOf('world-map'));
  await page.locator('[data-theadoc-setup] form button').click();
  await page.locator('[data-theadoc-setup] .theadoc-problem').waitFor();
  await page.locator('.theadoc-problem input[type="file"]').setInputFiles(pack('world-countries'));
  await page.locator('#answers button').first().waitFor();
}, { expectedErrors: /file:\/\/.*\.vzpk|net::ERR_FAILED/ });

  const html = await readFile(viewFile('world-map'), 'utf8');
  const context = JSON.parse(/<script type="application\/json" id="theadoc-view">(.*?)<\/script>/s.exec(html)[1]);
  const harness = join(scratch, 'harness.html');
  const filename = join(scratch, 'harness.js');
  await writeFile(harness, activityFrame({
    title: 'Harness', common: '', styles: '', markup: '<input type="file">', context,
    code: await bundleActivity({ filename, libraries: [], source: `import { slot } from 'theadoc';
const map = slot('map');
document.querySelector('input').onchange = async ({ target }) => {
  try {
    const pack = await map.loadFile(target.files[0]);
    const countries = await pack.json('countries.json');
    document.body.dataset.result = pack.id + ' ' + map.current + ' ' + Object.keys(countries).length;
  } catch (error) {
    document.body.dataset.result = 'error ' + error.code;
  }
};` }),
  }));

await check('world-map: slot.loadFile opens a pack file and rejects others', async page => {
  await page.goto(pathToFileURL(harness).href);
  await page.locator('input').setInputFiles(pack('vie-fpt-speech'));
  await page.locator('body[data-result]').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-result'), 'error integrity');
  await page.locator('input').setInputFiles(pack('world-countries'));
  await page.waitForFunction(() => document.body.dataset.result?.startsWith('world-countries'));
  assert.match(await page.locator('body').getAttribute('data-result'), /^world-countries world-countries \d{3}$/);
});
