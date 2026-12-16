import { historyReady, state } from './view.js';
import { illustratedChoice } from './illustrated-choice.js';
import { datasetChoice } from './choice-drawings.js';
import { slot } from './datasets.js';
import { loadProblem } from './session.js';

/**
 * @param {string} name
 * @param {(mode: string) => void} start
 * @param {(id: string, linked: boolean, restoring: boolean) => boolean | void} [update]
 * @param {() => { slot: import('./datasets.js').DatasetSlot, id: string }[]} [dependencies]
 */
export async function datasetSetup(name, start, update, dependencies) {
  const target = slot(name);
  const dialog = /** @type {HTMLDialogElement} */ (document.querySelector('[data-vizint-setup]'));
  const cards = /** @type {HTMLFieldSetElement} */ (dialog.querySelector('[data-vizint-choices]'));
  const picker = illustratedChoice(cards, target.options.map(datasetChoice), { required: true });
  const resume = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-vizint-resume]'));
  const change = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-vizint-change]'));
  const form = /** @type {HTMLFormElement} */ (dialog.querySelector('form'));
  const cancel = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-vizint-close]'));
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  dialog.append(status);
  let active = false;
  let pending = false;
  let revision = 0;
  cards.addEventListener('change', () => update?.(picker.value, false, false));
  const validForm = () => Boolean(picker.value) && form.checkValidity()
    && (dependencies?.() ?? []).every(entry => entry.slot.options.some(option => option.id === entry.id));
  const controlSelector = 'form button, form .theadoc-choice input, [data-vizint-resume], [data-vizint-change]';
  async function apply(mode = '') {
    if (pending || !validForm()) return;
    const id = picker.value;
    const request = ++revision;
    const controls = [...dialog.querySelectorAll(controlSelector)];
    const requested = [{ slot: target, id }, ...(dependencies?.() ?? [])];
    let failed = requested[0];
    pending = true;
    for (const control of controls) control.setAttribute('disabled', '');
    status.textContent = 'Loading…';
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
      start(mode);
      active = true;
    } catch (problem) {
      if (request !== revision) return;
      if (!dialog.open) dialog.showModal();
      status.replaceChildren(loadProblem({
        state: 'error', error: problem instanceof Error ? problem : new Error(String(problem)),
        slot: failed.slot, id: failed.id, retry: () => { if (request === revision) void apply(mode); },
      }, 'Could not load the selection.'));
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
  document.querySelector('[data-vizint-open-setup]')?.addEventListener('click', () => {
    picker.value = target.current;
    update?.(picker.value, false, true);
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
  const linkCompatible = update?.(picker.value, Boolean(linked), true) !== false;
  addEventListener('hashchange', () => {
    if (active || pending) return;
    const next = linkSelection();
    if (!valid(next)) return;
    picker.value = String(next);
    if (update?.(picker.value, true, true) !== false) void apply();
  });
  // With any link, such as `#daily`, the learner came for something: start with their last choice.
  if ((valid(linked) || (location.hash.length > 1 && valid(saved))) && linkCompatible && validForm()) apply();
  else {
    form.hidden = resume.hidden = change.hidden = false;
    if (!linked && valid(saved) && validForm()) { form.hidden = true; resume.textContent = 'Resume ' + datasetChoice(target.option(picker.value)).title; }
    else resume.hidden = change.hidden = true;
    cancel.hidden = true;
    dialog.showModal();
  }
}
