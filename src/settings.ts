export type OpenIn = 'tab' | 'popup';

export const THEMES = [
  { id: 'system', label: 'System light/dark' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'gruvbox', label: 'Gruvbox dark' },
  { id: 'nord', label: 'Nord' },
  { id: 'catppuccin', label: 'Catppuccin Mocha' },
  { id: 'solarized-light', label: 'Solarized light' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

export interface Settings {
  openIn: OpenIn;
  theme: ThemeId;
  /** Applied after the theme, so it can override any variable or rule. */
  customCss: string;
}

export const DEFAULTS: Settings = { openIn: 'tab', theme: 'system', customCss: '' };

const KEY = 'settings';

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
  const settings = { ...DEFAULTS, ...stored };
  if (!THEMES.some((t) => t.id === settings.theme)) settings.theme = DEFAULTS.theme;
  return settings;
}

export async function saveSettings(changes: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...changes };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(listener: (settings: Settings) => void) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && KEY in changes) void loadSettings().then(listener);
  });
}

/** Apply the theme and custom CSS to the current page. */
export function applyLook(settings: Settings, doc: Document = document) {
  doc.documentElement.dataset.theme = settings.theme;
  let style = doc.getElementById('tb-custom-css') as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = 'tb-custom-css';
    doc.head.append(style);
  }
  style.textContent = settings.customCss;
}
