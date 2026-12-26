// TPR board.
import assert from 'node:assert/strict';
import { check, copyOf, origin, pack, readEvents, revisit } from './bench.mjs';

await check('tprboard: setup starts a textured board and remembers the language', async page => {
  await page.goto(`${origin}tprboard/view.html`);
  await page.locator('#setup[open]').waitFor();
  assert.equal(await page.locator('#setup [data-theadoc-choices] input[type=radio]').count(), 6);
  await page.locator('#setup label:has(input[value="tprboard-fra"])').click();
  await page.locator('#start').click();
  await page.locator('#game[data-ready]').waitFor();
  await page.locator('#replay:enabled').waitFor();
  assert.equal(await page.locator('#prompt').getAttribute('lang'), 'fr');
  await revisit(page, `${origin}tprboard/view.html`);
  const resume = page.getByRole('button', { name: 'Resume French', exact: true });
  const change = page.getByRole('button', { name: 'Change', exact: true });
  await resume.waitFor();
  assert.notEqual(await resume.evaluate(button => getComputedStyle(button).backgroundColor),
    await change.evaluate(button => getComputedStyle(button).backgroundColor));
  await resume.click();
  await page.locator('#game[data-ready]').waitFor();
  assert.equal(await page.locator('#setup[open]').count(), 0);
  await page.locator('#language-button').click();
  await page.locator('#setup label:has(input[value="tprboard-arb"])').click();
  await page.locator('#start').click();
  await page.locator('#game[data-ready] #prompt[lang="ar"]').waitFor();
});

await check('tprboard: hosted setup selects and remembers a language on mobile', async page => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(`${origin}tprboard/`);
  const frame = page.frameLocator('#activity iframe');
  const setup = frame.locator('#setup[open]');
  await setup.waitFor();
  assert.equal(await setup.locator('.theadoc-choice-card svg').count(), 6);
  assert.ok(await setup.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth));
  await frame.locator('#setup label:has(input[value="tprboard-vie"])').click();
  await frame.locator('#start').click();
  await frame.locator('#game[data-ready] #prompt[lang="vi"]').waitFor();
  // The host's address now links to the choice.
  assert.equal(new URL(page.url()).hash, '#language=tprboard-vie');
  await revisit(page, `${origin}tprboard/`);
  await frame.getByRole('button', { name: 'Change', exact: true }).click();
  assert.equal(await setup.locator('input:checked').inputValue(), 'tprboard-vie');
  await frame.locator('#start').click();
  await frame.locator('#game[data-ready] #prompt[lang="vi"]').waitFor();
  await frame.locator('#replay:enabled').waitFor();
}, {
  // Chrome can block the dialog's initial autofocus in the sandboxed iframe.
  expectedErrors: /^Permissions policy violation: focus-without-user-activation is not allowed in this document\. .*\/tprboard\/view\.html(?:\?lang=[\w-]+)?$/,
});

await check('tprboard: a real drag completes a round and updates the streak', async page => {
  // Always pick the last candidate and leave the shuffled board cells in order.
  await page.addInitScript(() => {
    const random = Math.random;
    Math.random = () => .999 + random() / 1000;
  });
  await page.goto(`${origin}tprboard/view.html#language=tprboard-fra`);
  await page.locator('#game[data-ready]').waitFor();
  const canvas = await page.locator('#board canvas').boundingBox();
  assert.ok(canvas);
  const { PerspectiveCamera, Vector3 } = await import('three');
  const aspect = canvas.width / canvas.height;
  const camera = new PerspectiveCamera(45, aspect, .1, 100);
  camera.position.set(0, 18, 15);
  camera.rotation.set(-.98, 0, 0);
  camera.zoom = Math.min(1, aspect / .85);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const point = (x, y, z) => {
    const projected = new Vector3(x, y, z).project(camera);
    return [canvas.x + (1 + projected.x) * canvas.width / 2, canvas.y + (1 - projected.y) * canvas.height / 2];
  };
  const source = point(-4, .75, -4);
  const destination = point(0, 0, -4);
  const count = page.locator('#streak-count');
  const dragUntil = async (from, to, done) => {
    for (const dy of [0, -8, 8, -16, 16]) {
      await page.mouse.move(from[0], from[1] + dy);
      await page.mouse.down();
      await page.mouse.move(...to);
      await page.mouse.up();
      if (await done()) return;
    }
    assert.fail('Drag did not reach the expected outcome');
  };
  await dragUntil(source, destination, async () => await count.textContent() === '1');
  const rounds = async () => (await readEvents(page)).filter(event => event.data?.language === 'fra').sort((a, b) => a.at - b.at);
  const learned = await rounds();
  assert.equal(learned.length, 1);
  assert.equal(learned[0].score, 1);
  assert.equal(typeof learned[0].data.task, 'string');
  await page.reload();
  await page.locator('#game[data-ready]').waitFor();
  assert.equal(await count.textContent(), '1');
  await dragUntil(point(0, .75, -4), point(-4, 0, -4), async () => await count.textContent() === '0');
  await dragUntil(source, destination, () => page.locator('#prompt.success').isVisible());
  const retried = await rounds();
  assert.equal(retried.length, 2);
  assert.equal(retried[1].score, -2);
});

await check('tprboard: a copied view recovers from local pack files', async page => {
  const copied = await copyOf('tprboard');
  await page.goto(`${copied}#language=tprboard-fra`);
  const file = page.locator('[data-theadoc-setup] input[type=file]');
  for (let i = 0; i < 2; i++) {
    await file.waitFor();
    const label = (await file.locator('..').textContent()).trim();
    const missing = page.getByLabel(label, { exact: true });
    await missing.setInputFiles(pack(label.includes('Board models') ? 'tprboard-models' : 'tprboard-fra'));
    await missing.waitFor({ state: 'detached' });
  }
  await page.locator('#game[data-ready]').waitFor();
  await page.locator('#replay:enabled').waitFor();
}, { expectedErrors: /file:\/\/.*\.vzpk|net::ERR_FAILED|URL scheme "file" is not supported/ });
