import assert from 'node:assert/strict';
import test from 'node:test';
import { validateInteractionMarkup, validateInteractions } from '../src/view-interactions.mjs';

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
