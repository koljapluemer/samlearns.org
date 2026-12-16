const interactionModes = {
  setup: ['none', 'screen'],
  settings: ['none', 'inline'],
};

export function validateInteractions(view) {
  for (const [field, values] of Object.entries(interactionModes)) {
    if (!values.includes(view[field])) throw new Error(`Expected explicit ${field}: ${values.join(', ')}`);
  }
}

export function validateInteractionMarkup(view, markup) {
  validateInteractions(view);
  markup = markup.replace(/<!--[\s\S]*?-->/g, '');
  const tags = markup.match(/<[a-z][\w-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? [];
  const withMarker = name => tags.filter(tag => new RegExp(`\\sdata-vizint-${name}(?=[\\s=>])`).test(tag));
  const dialogs = withMarker('setup');
  const triggers = withMarker('open-setup');
  if (view.setup === 'screen') {
    if (dialogs.length !== 1 || !dialogs[0].startsWith('<dialog ') || !triggers.length) {
      throw new Error('setup: expected one dialog and at least one trigger');
    }
    const id = /\sid="([^"]+)"/.exec(dialogs[0])?.[1];
    if (!id || triggers.some(tag => !tag.includes(`aria-controls="${id}"`))) {
      throw new Error('setup: triggers must identify their dialog with aria-controls');
    }
    const body = markup.slice(markup.indexOf(dialogs[0]) + dialogs[0].length).split('</dialog>')[0];
    if (!/<button\b[^>]*\btype="submit"/.test(body)) throw new Error('setup: expected a submit action in the setup dialog');
  } else if (dialogs.length || triggers.length) {
    throw new Error('setup: markup must match the declared none mode');
  }
  if ((view.settings === 'inline') !== Boolean(withMarker('settings-inline').length)) {
    throw new Error(`settings: markup must match the declared ${view.settings} mode`);
  }
}
