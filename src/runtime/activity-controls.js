import { historyReady, state } from './view.js';
import { illustratedChoice } from './illustrated-choice.js';
import { datasetChoice } from './choice-drawings.js';
import { slot } from './datasets.js';
import { loadProblem } from './session.js';
import { t } from '../lib/i18n/index.mjs';

/**
 * The setup dialog of a view: the learner picks a dataset for the slot `name`,
 * unless a link or an earlier visit already says which.
 * @param {string} name
 * @param {(mode: string) => unknown} start called once, when the first choice has loaded, with the
 *   value of the submit button used; usually creates the dataset session, which follows later choices itself
 * @param {{
 *   again?: (mode: string) => void,
 *   update?: (id: string, origin: 'link' | 'saved' | 'choice') => boolean | void,
 *   also?: () => { slot: import('./datasets.js').DatasetSlot, id: string }[],
 * }} [options]
 * `again` is called in place of `start` for later choices, the same dataset included. `update` adapts
 * the rest of the form to a dataset shown as picked, and may return false to refuse a link. `also`
 * lists datasets of other slots to load and select along with the picked one.
 */
export async function datasetSetup(name, start, { again, update, also = () => [] } = {}) {
  const target = slot(name);
  const dialog = /** @type {HTMLDialogElement} */ (document.querySelector('[data-theadoc-setup]'));
  const cards = /** @type {HTMLFieldSetElement} */ (dialog.querySelector('[data-theadoc-choices]'));
  const picker = illustratedChoice(cards, target.options.map(datasetChoice), { required: true });
  const resume = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-theadoc-resume]'));
  const change = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-theadoc-change]'));
  const form = /** @type {HTMLFormElement} */ (dialog.querySelector('form'));
  const cancel = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-theadoc-close]'));
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  dialog.append(status);
  let active = false;
  let pending = false;
  let revision = 0;
  cards.addEventListener('change', () => update?.(picker.value, 'choice'));
  const validForm = () => Boolean(picker.value) && form.checkValidity()
    && also().every(entry => entry.slot.options.some(option => option.id === entry.id));
  const controlSelector = 'form button, form .theadoc-choice input, [data-theadoc-resume], [data-theadoc-change]';
  async function apply(mode = '') {
    if (pending || !validForm()) return;
    const id = picker.value;
    const request = ++revision;
    const controls = [...dialog.querySelectorAll(controlSelector)];
    const requested = [{ slot: target, id }, ...also()];
    let failed = requested[0];
    pending = true;
    for (const control of controls) control.setAttribute('disabled', '');
    status.textContent = t('runtime.loading');
    try {
      for (const entry of requested) {
        failed = entry;
        await entry.slot.load(entry.id);
        if (request !== revision) return;
      }
      for (const entry of requested.slice(1)) entry.slot.select(entry.id);
      target.select(id);
      status.textContent = '';
      if (dialog.open) dialog.close();
      if (active) again?.(mode);
      else start(mode);
      active = true;
    } catch (problem) {
      if (request !== revision) return;
      if (!dialog.open) dialog.showModal();
      status.replaceChildren(loadProblem({
        state: 'error', error: problem instanceof Error ? problem : new Error(String(problem)),
        slot: failed.slot, id: failed.id, retry: () => { if (request === revision) void apply(mode); },
      }, t('runtime.loadFailed')));
    } finally {
      if (request === revision) {
        pending = false;
        for (const control of controls) control.removeAttribute('disabled');
      }
    }
  }
  // Clicks rather than the form's submit event, which a sandboxed frame blocks.
  // Enter in the form clicks the first submit button, so it arrives here too.
  for (const button of form.querySelectorAll('button[type="submit"]')) {
    button.addEventListener('click', event => {
      event.preventDefault();
      void apply(button.getAttribute('value') ?? '');
    });
  }
  cancel.onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    revision += 1;
    pending = false;
    status.textContent = '';
    for (const control of dialog.querySelectorAll(controlSelector)) {
      control.removeAttribute('disabled');
    }
  });
  dialog.addEventListener('cancel', event => { if (!active) event.preventDefault(); });
  change.onclick = () => {
    form.hidden = false;
    resume.hidden = change.hidden = true;
    picker.focus();
  };
  resume.onclick = () => apply();
  document.querySelector('[data-theadoc-open-setup]')?.addEventListener('click', () => {
    picker.value = target.current;
    update?.(picker.value, 'saved');
    form.hidden = false;
    resume.hidden = change.hidden = true;
    cancel.hidden = false;
    dialog.showModal();
  });
  // `start` may read the history.
  await historyReady();
  const linkSelection = () => new URLSearchParams(location.hash.slice(1)).get(name);
  const linked = linkSelection();
  const saved = state.get('slot:' + name);
  const valid = (/** @type {unknown} */ id) => target.options.some(option => option.id === id);
  picker.value = valid(linked) ? String(linked) : valid(saved) ? String(saved) : target.current;
  const linkCompatible = update?.(picker.value, linked ? 'link' : 'saved') !== false;
  addEventListener('hashchange', () => {
    if (active || pending) return;
    const next = linkSelection();
    if (!valid(next)) return;
    picker.value = String(next);
    if (update?.(picker.value, 'link') !== false) void apply();
  });
  // With any link, such as `#daily`, the learner came for something: start with their last choice.
  if ((valid(linked) || (location.hash.length > 1 && valid(saved))) && linkCompatible && validForm()) apply();
  else {
    form.hidden = resume.hidden = change.hidden = false;
    if (!linked && valid(saved) && validForm()) { form.hidden = true; resume.textContent = t('runtime.resume', { title: datasetChoice(target.option(picker.value)).title }); }
    else resume.hidden = change.hidden = true;
    cancel.hidden = true;
    dialog.showModal();
  }
}
