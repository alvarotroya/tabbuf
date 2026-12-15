import { THEMES, applyLook, loadSettings, onSettingsChanged, saveSettings, type OpenIn, type ThemeId } from '../../src/settings';

const VARIABLES: [string, string][] = [
  ['--tb-font', 'Font family'],
  ['--tb-font-size', 'Font size'],
  ['--tb-line-height', 'Line height of buffer lines (multiple of the font size)'],
  ['--tb-max-width', 'Width of the centred editor column'],
  ['--tb-radius', 'Corner radius of dialogs'],
  ['--tb-bg', 'Background'],
  ['--tb-surface', 'Dialog background'],
  ['--tb-fg', 'Text'],
  ['--tb-muted', 'Secondary text (URLs, hints)'],
  ['--tb-border', 'Borders'],
  ['--tb-accent', 'Accent'],
  ['--tb-header', 'Group header text'],
  ['--tb-cursor', 'Cursor'],
  ['--tb-selection', 'Visual selection'],
  ['--tb-active-line', 'Cursor line background'],
  ['--tb-search', 'Search match background'],
  ['--tb-error', 'Errors'],
  ['--tb-error-bg', 'Background of lines with errors'],
  ['--tb-new', 'New lines (tabs to open)'],
  ['--tb-dup', 'Duplicate marks'],
  ['--tb-overlay', 'Backdrop behind dialogs'],
];

const css = document.getElementById('css') as HTMLTextAreaElement;
const status = document.getElementById('status')!;
const themes = document.getElementById('themes')!;

function say(text: string) {
  status.textContent = text;
  setTimeout(() => (status.textContent === text ? (status.textContent = '') : undefined), 2000);
}

function renderThemes(current: ThemeId) {
  themes.replaceChildren(
    ...THEMES.map((t) => {
      const label = document.createElement('label');
      label.className = 'theme';
      label.dataset.preview = t.id;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'theme';
      input.value = t.id;
      input.checked = t.id === current;
      input.addEventListener('change', () => void saveSettings({ theme: t.id }).then(() => say(`Theme: ${t.label}`)));
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.innerHTML = '<i></i><i></i><i></i><i></i>';
      const name = document.createElement('span');
      name.textContent = t.label;
      label.append(input, swatch, name);
      return label;
    }),
  );
}

async function main() {
  const settings = await loadSettings();
  applyLook({ ...settings, customCss: '' });
  renderThemes(settings.theme);
  css.value = settings.customCss;
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="openIn"]')) {
    input.checked = input.value === settings.openIn;
    input.addEventListener('change', () => void saveSettings({ openIn: input.value as OpenIn }).then(() => say('Saved')));
  }
  document.getElementById('save')!.addEventListener('click', () => void saveSettings({ customCss: css.value }).then(() => say('Saved')));
  document.getElementById('reset')!.addEventListener('click', () => {
    css.value = '';
    void saveSettings({ customCss: '' }).then(() => say('Cleared'));
  });
  css.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      void saveSettings({ customCss: css.value }).then(() => say('Saved'));
    }
  });
  document.getElementById('shortcuts-link')!.addEventListener('click', (e) => {
    e.preventDefault();
    void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });
  const [command] = (await chrome.commands.getAll()).filter((c) => c.name === 'open-manager');
  document.getElementById('shortcut')!.textContent = command?.shortcut || 'not set';

  const table = document.getElementById('vars') as HTMLTableElement;
  for (const [name, what] of VARIABLES) {
    const row = table.insertRow();
    row.insertCell().innerHTML = `<code>${name}</code>`;
    row.insertCell().textContent = what;
  }
  onSettingsChanged((s) => applyLook({ ...s, customCss: '' }));
}

void main();
