// Which language of the site to show. Runs in the head of every page, before
// it paints. A visitor arriving from elsewhere is sent to this page in the
// language chosen with the switcher. Without a choice, an English page (the
// default address) goes to the browser's language, and a page in another
// language stays: its address asked for it, and a crawler must be able to
// read it. Links within the site keep the language.
(() => {
  const KEY = 'theadoc-locale';
  const script = document.currentScript;
  const page = document.documentElement.lang;
  /** @type {Record<string, string>} language to its folder, such as `{ en: '', de: 'de/' }` */
  const folders = JSON.parse(script.dataset.locales);
  const address = locale => new URL(document.documentElement.dataset.root + folders[locale] + script.dataset.path, location.href);

  const stored = () => {
    try { return localStorage.getItem(KEY); } catch { return null; }
  };

  // The switcher: remember the language, so later visits open in it, and
  // keep what the address says beyond the page, such as `#map=africa-countries`.
  addEventListener('click', event => {
    const link = event.target instanceof Element ? event.target.closest('a[data-locale]') : null;
    if (!link) return;
    link.search = location.search;
    link.hash = location.hash;
    try { localStorage.setItem(KEY, link.dataset.locale); } catch { /* The link still leads there. */ }
  });

  // Only real languages take part: the tests' pseudo language stays put.
  if (!(page in folders)) return;
  let arrived = true;
  try { arrived = !document.referrer || new URL(document.referrer).origin !== location.origin; } catch { /* An odd referrer counts as arriving. */ }
  if (!arrived) return;
  const primary = tag => tag.toLowerCase().split('-')[0];
  const has = tag => Object.keys(folders).find(locale => primary(locale) === primary(tag));
  const chosen = stored();
  const wanted = (chosen && has(chosen))
    ?? (page === 'en' ? (navigator.languages ?? []).map(has).find(Boolean) : undefined);
  if (!wanted || wanted === page) return;
  const target = address(wanted);
  target.search = location.search;
  target.hash = location.hash;
  location.replace(target);
})();
