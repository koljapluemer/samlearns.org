import assert from 'node:assert/strict';
import test from 'node:test';
import { validateInteractionMarkup, validateInteractions } from './view-interactions.mjs';

const direct = { setup: 'none', settings: 'none' };

test('every activity explicitly chooses its interaction modes', () => {
  assert.throws(() => validateInteractions({ setup: 'none' }), /explicit settings/);
  assert.throws(() => validateInteractions({ ...direct, setup: 'inline' }), /explicit setup/);
  assert.doesNotThrow(() => validateInteractions(direct));
});

test('inline settings require marked markup', () => {
  assert.throws(() => validateInteractionMarkup({ ...direct, settings: 'inline' }, '<label>Hints</label>'), /markup/);
  assert.doesNotThrow(() => validateInteractionMarkup({ ...direct, settings: 'inline' }, '<label data-theadoc-settings-inline>Hints</label>'));
});

test('sidebar settings are one marked panel', () => {
  const sidebar = { ...direct, settings: 'sidebar' };
  const panel = '<div data-theadoc-settings-sidebar></div>';
  assert.doesNotThrow(() => validateInteractionMarkup(sidebar, panel));
  assert.throws(() => validateInteractionMarkup(sidebar, panel + panel), /one sidebar panel/);
  assert.throws(() => validateInteractionMarkup(sidebar, '<div data-theadoc-settings-inline></div>'), /markup/);
  assert.throws(() => validateInteractionMarkup(direct, panel), /markup/);
});

test('a setup screen needs a submit action', () => {
  const setup = { ...direct, setup: 'screen' };
  const trigger = '<button data-theadoc-open-setup aria-controls="setup">Setup</button>';
  assert.throws(() => validateInteractionMarkup(setup, trigger + '<dialog data-theadoc-setup id="setup"></dialog>'), /submit/);
  assert.doesNotThrow(() => validateInteractionMarkup(setup, trigger +
    '<dialog data-theadoc-setup id="setup"><button type="submit">Start</button></dialog>'));
});

test('markers count only on real elements', () => {
  const setup = { ...direct, setup: 'screen' };
  const dialog = '<dialog data-theadoc-setup id="setup"><button type="submit">Start</button></dialog>';
  const trigger = '<button data-theadoc-open-setup aria-controls="setup">Setup</button>';
  // A marker in a comment or inside an attribute's value marks nothing.
  assert.throws(() => validateInteractionMarkup(setup, dialog + '<!-- ' + trigger + ' -->'), /one dialog and at least one trigger/);
  assert.doesNotThrow(() => validateInteractionMarkup(direct, '<p title="<dialog data-theadoc-setup>">Text</p>'));
  assert.doesNotThrow(() => validateInteractionMarkup(direct, '<p title=" data-theadoc-settings-sidebar ">Text</p>'));
  // A submit button after the dialog is not in it; one nested deeper is.
  assert.throws(() => validateInteractionMarkup(setup, trigger
    + '<dialog data-theadoc-setup id="setup"><p>Pick</p></dialog><button type="submit">Start</button>'), /submit/);
  assert.doesNotThrow(() => validateInteractionMarkup(setup, trigger
    + '<dialog data-theadoc-setup id="setup"><form><div><button type="submit">Start</button></div></form></dialog>'));
  // Attribute order and quoting do not matter.
  assert.doesNotThrow(() => validateInteractionMarkup(setup, "<button aria-controls='setup' data-theadoc-open-setup>Setup</button>" + dialog));
});

// Tests are the exception: one may hold a view against the script that makes its data.
test('src imports nothing from scripts', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const src = new URL('../../src/', import.meta.url);
  for (const entry of await readdir(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(mjs|js|ts)$/.test(entry.name) || entry.name.endsWith('.test.mjs')) continue;
    const text = await readFile(new URL(entry.name, new URL(`${entry.parentPath}/`, 'file://')), 'utf8');
    assert.doesNotMatch(text, /from '[^']*\/scripts\//, `${entry.parentPath}/${entry.name}`);
  }
});
