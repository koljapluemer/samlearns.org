// The site's page around a view. A view does all of its own learning logic,
// keeps its own data and works without this page; here are the menu, the
// notices, the address bar and the record of opened views.
import { markOpened } from './storage.mjs';
import { LINK_KEY, withSelection } from './link.mjs';
import { t } from './i18n.mjs';

const mount = document.querySelector('#activity');
const slug = mount.dataset.entry;
const frame = document.querySelector('#activity-template').content.firstElementChild.cloneNode();
const retry = document.querySelector('#retry');
const status = document.querySelector('#save-status');

const send = message => frame.contentWindow.postMessage(message, '*');

// The menu drawer. A modal <dialog> brings focus trapping, Escape and focus
// return; a click on the backdrop lands on the dialog itself.
const menu = document.querySelector('#view-menu');
const menuOpen = document.querySelector('#menu-open');
menuOpen.addEventListener('click', () => menu.showModal());
menu.addEventListener('click', event => {
  if (event.target === menu) menu.close();
});

// A view with `settings: sidebar` marks a panel, which moves from its document
// into the menu. Its listeners come along, so the view still handles it.
function takeSettings() {
  const panel = frame.contentDocument?.querySelector('[data-theadoc-settings-sidebar]');
  if (panel) document.querySelector('#view-settings').replaceChildren(panel);
}
// A button there that opens the view's setup dialog first closes the menu, so
// that the focus ends up in the dialog.
menu.addEventListener('click', event => {
  if (event.target.closest('[data-theadoc-open-setup]')) menu.close();
}, { capture: true });

// With a mouse, the menu button fades after a while without movement.
let idleTimer;
function wake() {
  delete document.documentElement.dataset.idle;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { document.documentElement.dataset.idle = ''; }, 3000);
}
addEventListener('pointermove', event => { if (event.pointerType === 'mouse') wake(); });
wake();

// Browser fullscreen covers the whole page, so the menu stays reachable.
const toggle = document.querySelector('#fullscreen-toggle');
document.querySelector('#fullscreen-item').hidden = !document.fullscreenEnabled;
toggle.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      menu.close();
      await document.documentElement.requestFullscreen();
    }
  } catch {
    notify(t('view.fullscreenFailed'));
  }
});

// The credit line under the view opens the drawer at its Credits section.
document.querySelector('#credit-line')?.addEventListener('click', () => {
  menu.showModal();
  const credits = document.querySelector('#credits');
  credits.scrollIntoView({ block: 'nearest' });
  credits.focus();
});

// Tells the view how much of its bottom edge the notices cover, so it can lift
// what sits there out of their way while they show.
const notices = document.querySelector('.view-notices');
let noticeClearance = 0;
const sendClearance = () => send({ type: 'insets', bottom: noticeClearance });
new ResizeObserver(() => {
  const { top, height } = notices.getBoundingClientRect();
  noticeClearance = height ? Math.max(0, Math.ceil(mount.getBoundingClientRect().bottom - top)) : 0;
  sendClearance();
}).observe(notices);

const saveToast = document.querySelector('#save-toast');
const saveLine = document.querySelector('#save-line');
const savedText = saveLine.textContent;
// Problems show as a toast over the view, and in the drawer's save line.
function notify(text) {
  status.textContent = text;
  saveToast.hidden = !text;
  saveLine.textContent = text || savedText;
}

const problems = {
  save: t('view.saveFailed'),
  load: t('view.loadFailed'),
};

window.addEventListener('message', ({ source, origin, data }) => {
  // Views are served from this origin and keep it (allow-same-origin), for
  // their storage and for embedded players such as YouTube's.
  if (source !== frame.contentWindow || origin !== location.origin || !data) return;
  if (data.type === 'hello') sendClearance();
  if (data.type === 'storage') {
    notify(problems[data.problem] ?? '');
    retry.hidden = data.problem !== 'save';
  }
  // A dataset the learner chose goes into the address bar, so the page's link
  // opens the view with it. Replacing the entry keeps Back leaving the view.
  if (data.type === 'selection' && LINK_KEY.test(data.name) && LINK_KEY.test(data.id)) {
    const hash = withSelection(location.hash, data.name, data.id);
    if (hash !== location.hash) history.replaceState(history.state, '', hash);
  }
});

// A link to this page followed from here, or a fragment typed into the address
// bar, changes only the fragment: the view hears it as its own hash change.
addEventListener('hashchange', () => {
  frame.contentWindow?.location.replace(new URL(location.hash || '#', frame.contentWindow.location.href).href);
});

retry.addEventListener('click', () => send({ type: 'save' }));
// A link to the page, such as `city-map/#daily` or `world-map/#map=africa-countries`, goes on to the view.
// One view.html serves every language; `lang` tells it this page's.
const view = new URL(`${document.documentElement.dataset.root}${slug}/view.html`, location.href);
view.searchParams.set('lang', document.documentElement.lang);
frame.src = view.href + location.hash;
frame.addEventListener('load', () => {
  takeSettings();
  const loading = mount.querySelector('.view-loading');
  loading?.addEventListener('transitionend', () => loading.remove(), { once: true });
  loading?.classList.add('done');
}, { once: true });
mount.append(frame);

// The front page's recent row. Reloads within a few minutes count as one open.
// The key's `["guest"]` matches the view state key in src/runtime/view.js; it stays as it is.
const openedKey = `theadoc-opened-at/["guest"]/${slug}`;
const openedAt = Date.now();
let lastOpened = 0;
try {
  lastOpened = Number(localStorage.getItem(openedKey));
} catch {
  // Without local storage every load counts.
}
if (!(openedAt - lastOpened < 10 * 60_000)) {
  markOpened(slug, openedAt).then(() => {
    try {
      localStorage.setItem(openedKey, String(openedAt));
    } catch {
      // As above.
    }
  }, () => {});
}
