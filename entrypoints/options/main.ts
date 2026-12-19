import { BROWSER_NAME, openShortcutSettings } from '../../src/browser/platform';
import { viewOf, viewOptions, type View } from '../../src/core/render';
import { applyLook, loadSettings, onSettingsChanged, saveSettings, type ConfirmMode, type Density, type OpenIn, type Settings, type ThemeId } from '../../src/settings';
import { SYSTEM_THEME, THEMES, themeById } from '../../src/themes';

const VARIABLES: [string, string][] = [
  ['--tb-font', 'Font family'],
  ['--tb-font-size', 'Font size'],
  ['--tb-line-height', 'Line height of buffer lines (multiple of the font size)'],
  ['--tb-min-width', 'Narrowest editor column'],
  ['--tb-max-width', 'Widest editor column; longer lines scroll sideways'],
  ['--tb-title-width', 'Widest title column before the URLs, in characters (a number); narrower windows use less'],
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
  setTimeout(() => {
    if (status.textContent === text) status.textContent = '';
  }, 2000);
}

function themeOption(id: string, label: string, current: ThemeId): HTMLLabelElement {
  const option = document.createElement('label');
  option.className = 'theme';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'theme';
  input.value = id;
  input.checked = id === current;
  input.addEventListener('change', () => void saveSettings({ theme: id }).then(() => say(`Theme: ${label}`)));
  const swatch = document.createElement('span');
  swatch.className = 'swatch';
  const palettes = id === SYSTEM_THEME.id ? [themeById('light')!, themeById('dark')!] : [themeById(id)!];
  for (const t of palettes) {
    const p = t.palette;
    for (const color of id === SYSTEM_THEME.id ? [p.bg, p.accent] : [p.bg, p.fg, p.accent, p.header]) {
      const i = document.createElement('i');
      i.style.background = color;
      swatch.append(i);
    }
  }
  const name = document.createElement('span');
  name.textContent = label;
  option.append(input, swatch, name);
  return option;
}

function renderThemes(current: ThemeId) {
  const section = (title: string, options: HTMLLabelElement[]) => {
    const h = document.createElement('h3');
    h.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'theme-grid';
    grid.append(...options);
    return [h, grid];
  };
  themes.replaceChildren(
    ...section('Automatic', [themeOption(SYSTEM_THEME.id, SYSTEM_THEME.label, current)]),
    ...section('Dark', THEMES.filter((t) => t.kind === 'dark').map((t) => themeOption(t.id, t.label, current))),
    ...section('Light', THEMES.filter((t) => t.kind === 'light').map((t) => themeOption(t.id, t.label, current))),
  );
}

const VIEW_INPUTS = [
  ['viewTab', 'tab'],
  ['viewPopup', 'popup'],
] as const;

/** Check the radio buttons that match the settings. */
function showChoices(settings: Settings) {
  const check = (name: string, value: string) => {
    for (const input of document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)) input.checked = input.value === value;
  };
  check('openIn', settings.openIn);
  check('density', settings.density);
  check('confirm', settings.confirm);
  check('theme', settings.theme);
  for (const [name, key] of VIEW_INPUTS) check(name, viewOf({ urls: settings.showUrls[key], titles: settings.showTitles[key] }));
}

async function main() {
  const settings = await loadSettings();
  applyLook({ ...settings, customCss: '' });
  renderThemes(settings.theme);
  css.value = settings.customCss;
  showChoices(settings);
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="openIn"]')) {
    input.addEventListener('change', () => void saveSettings({ openIn: input.value as OpenIn }).then(() => say('Saved')));
  }
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="density"]')) {
    input.addEventListener('change', () => void saveSettings({ density: input.value as Density }).then(() => say('Saved')));
  }
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="confirm"]')) {
    input.addEventListener('change', () => void saveSettings({ confirm: input.value as ConfirmMode }).then(() => say('Saved')));
  }
  for (const [name, key] of VIEW_INPUTS) {
    for (const input of document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)) {
      input.addEventListener('change', async () => {
        const current = await loadSettings();
        const o = viewOptions(input.value as View);
        await saveSettings({
          showUrls: { ...current.showUrls, [key]: o.urls },
          showTitles: { ...current.showTitles, [key]: o.titles ?? true },
        });
        say('Saved');
      });
    }
  }
  let timer: number | undefined;
  css.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => void saveSettings({ customCss: css.value }).then(() => say('Saved')), 400);
  });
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
  const shortcuts = document.getElementById('shortcuts-link')!;
  shortcuts.textContent = `change it in ${BROWSER_NAME}'s shortcut settings`;
  shortcuts.addEventListener('click', () => void openShortcutSettings());
  const [command] = (await chrome.commands.getAll()).filter((c) => c.name === 'open-manager');
  document.getElementById('shortcut')!.textContent = command?.shortcut || 'not set';
  document.getElementById('shortcut-unset')!.hidden = Boolean(command?.shortcut);

  const table = document.getElementById('vars') as HTMLTableElement;
  for (const [name, what] of VARIABLES) {
    const row = table.insertRow();
    const code = document.createElement('code');
    code.textContent = name;
    row.insertCell().append(code);
    row.insertCell().textContent = what;
  }
  // The editor changes settings too (gd, gD, :colorscheme); keep the controls in step.
  onSettingsChanged((s) => {
    applyLook({ ...s, customCss: '' });
    showChoices(s);
  });
}

void main();
