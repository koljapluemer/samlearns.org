import { t } from '../lib/i18n/index.mjs';

// The settings of a view with `settings: sidebar`. On the site, src/shared/host.mjs
// takes the marked panel out of the view and into the site's menu, before the
// view is uncovered. Everywhere else the panel stays in this drawer of the
// view's own, whose button hides itself once the panel is gone (frame.css).

const panel = document.querySelector('[data-theadoc-settings-sidebar]');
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
