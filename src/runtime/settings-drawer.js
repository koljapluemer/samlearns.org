import { t } from '../lib/i18n/index.mjs';

// The settings of a view with `settings: sidebar`: one marked panel, which the
// view reaches through `settingsPanel()` and nowhere else. On the site,
// src/shared/host.mjs takes the panel out of the view and into the site's
// menu, before the view is uncovered. Everywhere else the panel stays in this
// drawer of the view's own, whose button hides itself once the panel is gone
// (frame.css). The panel is found here, when the view's script starts, so it
// stays in reach wherever it ends up.

const panel = /** @type {HTMLElement | null} */ (document.querySelector('[data-theadoc-settings-sidebar]'));

/**
 * The view's settings panel and what is in it. A view looks its settings up
 * here, never in `document`: on the site the panel is in the site's menu, in
 * another document, where `document.querySelector` no longer finds it.
 * Listeners set on these elements keep working there.
 */
export function settingsPanel() {
  if (!panel) throw new Error('This view has no settings panel: declare settings: sidebar and mark one element with data-theadoc-settings-sidebar');
  return {
    panel,
    /** The first element in the panel that matches; throws when there is none. @param {string} selector */
    find(selector) {
      const found = panel.querySelector(selector);
      if (!found) throw new Error(`The settings panel has no ${selector}`);
      return /** @type {HTMLElement} */ (found);
    },
    /** @param {string} selector @returns {HTMLElement[]} */
    findAll: selector => [.../** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll(selector))],
  };
}

if (panel) {
  const drawer = document.createElement('dialog');
  drawer.className = 'theadoc-settings';
  drawer.setAttribute('aria-label', t('runtime.settings'));

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'theadoc-settings-open';
  open.textContent = '☰';
  open.setAttribute('aria-label', t('runtime.settings'));
  open.setAttribute('aria-haspopup', 'dialog');
  open.onclick = () => drawer.showModal();

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'theadoc-settings-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', t('runtime.settings.close'));
  close.onclick = () => drawer.close();

  // A click on the backdrop lands on the dialog itself.
  drawer.addEventListener('click', event => { if (event.target === drawer) drawer.close(); });
  // First out of the way, then the setup dialog opens.
  drawer.addEventListener('click', event => {
    if (/** @type {Element} */ (event.target).closest('[data-theadoc-open-setup]')) drawer.close();
  }, { capture: true });

  const content = document.createElement('div');
  content.append(close, panel);
  drawer.append(content);
  document.body.append(open, drawer);
}
