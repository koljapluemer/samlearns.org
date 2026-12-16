// One view's card in a front-page row. The build renders rows with it and the
// browser renders the recent row with it, so both look the same.

/** @param {string} text */
export const escapeHTML = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/**
 * @param {{ path: string, title: string, description: string, preview?: string }} card
 * paths are relative to the front page
 */
export function cardHTML({ path, title, description, preview }) {
  return `<li class="home-card group relative">
    <article class="h-full overflow-hidden rounded-xl border border-base-300 bg-base-100 transition-colors group-hover:border-primary group-focus-within:border-primary group-focus-within:ring-2 group-focus-within:ring-primary/40">
      ${preview
        ? `<img class="aspect-[768/464] w-full border-b border-base-300 bg-base-200 object-cover" src="./${escapeHTML(preview)}" width="768" height="464" alt="" loading="lazy" decoding="async">`
        : '<div class="aspect-[768/464] w-full border-b border-base-300 bg-base-200"></div>'}
      <div class="grid gap-1 p-4">
        <h3 class="font-semibold leading-snug"><a class="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none" href="./${escapeHTML(path)}">${escapeHTML(title)}</a></h3>
        <p class="line-clamp-2 text-sm leading-relaxed text-base-content/75">${escapeHTML(description)}</p>
      </div>
    </article>
  </li>`;
}
