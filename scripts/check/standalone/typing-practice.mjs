// Typing practice.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { check, copyOf } from './bench.mjs';

await check('typing practice: edits, composition, and timing work offline', async (page, { requests }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.clock.install();
  await page.goto(await copyOf('typing-practice'));
  const input = page.locator('#typing-input');
  const line = () => page.locator('#current .prompt').allTextContents().then(words => words.join(' '));
  const set = (value, isComposing = false) => input.evaluate((field, data) => {
    field.value = data.value;
    field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: data.isComposing }));
  }, { value, isComposing });
  const first = await line();
  await input.press('z');
  assert.equal(await page.locator('#current .wrong').count(), 1);
  await input.press('Backspace');
  assert.equal(await page.locator('#current .wrong').count(), 0);
  await input.press('z');
  await input.selectText();
  await page.keyboard.insertText(first[0]);
  assert.equal(await page.locator('#current .correct').count(), 1);
  await page.locator('.theadoc-settings-open').click();
  await page.locator('#hints').getByText('TELEX', { exact: true }).click();
  await page.locator('.theadoc-settings-close').click();
  assert.equal(await input.inputValue(), first[0]);
  assert.equal(await page.locator('.word code').count(), 6);

  await input.dispatchEvent('compositionstart');
  await set(first, true);
  assert.equal(await line(), first);
  await input.evaluate((field, value) => {
    field.dispatchEvent(new CompositionEvent('compositionend'));
    field.value = value;
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    field.value = 'v';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }, first.normalize('NFD'));
  await page.clock.runFor(500);
  assert.notEqual(await line(), first);
  assert.equal(await input.inputValue(), 'v');
  assert.equal(await page.locator('#accuracy').textContent(), '100%');

  const second = await line();
  await input.dispatchEvent('compositionstart');
  await set(second, true);
  await set('v', true);
  await input.dispatchEvent('compositionend');
  await page.clock.runFor(500);
  assert.equal(await line(), second);
  await input.dispatchEvent('compositionstart');
  await set('!'.repeat(second.length), true);
  await input.dispatchEvent('compositionend');
  await page.clock.runFor(500);
  assert.notEqual(await line(), second);
  assert.equal(await input.inputValue(), '');
  assert.equal(await page.locator('#accuracy').textContent(), Math.round(first.length * 100 / (first.length + second.length)) + '%');

  await page.clock.runFor(11_000);
  const idleTime = await page.locator('#time').textContent();
  await page.clock.runFor(2000);
  assert.equal(await page.locator('#time').textContent(), idleTime);
  await set('v');
  await page.clock.runFor(1500);
  assert.notEqual(await page.locator('#time').textContent(), idleTime);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const hiddenTime = await page.locator('#time').textContent();
  await page.clock.runFor(1500);
  assert.equal(await page.locator('#time').textContent(), hiddenTime);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await page.reload();
  assert.equal(await page.locator('#hints input:checked').inputValue(), 'telex');
  assert.deepEqual(requests.filter(url => !url.startsWith('file:')), []);
});
