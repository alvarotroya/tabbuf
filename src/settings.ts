import type { View } from './core/render';
import { SYSTEM_THEME, themeById, themeCss } from './themes';

export type OpenIn = 'tab' | 'popup';

export type ThemeId = string;

export type Density = 'comfortable' | 'compact';

export type ConfirmMode = 'always' | 'simple';

export interface Settings {
  openIn: OpenIn;
  theme: ThemeId;
  /** Applied after the theme, so it can override any variable or rule. */
  customCss: string;
  density: Density;
  /** Show URLs when the editor opens, per kind of editor; `gd` toggles and remembers. */
  showUrls: Record<OpenIn, boolean>;
  /** Show titles when the editor opens; `gD` toggles and remembers. Off with URLs on is the URL view. */
  showTitles: Record<OpenIn, boolean>;
  /** The view the bookmark buffer opens in; `gd` and `gD` there change it. */
  bookmarkView: View;
  /** 'simple': skip the dialog when nothing closes, opens or loads a new URL. */
  confirm: ConfirmMode;
  /** Whether help was shown on first use. */
  seenHelp: boolean;
}

export const DEFAULTS: Settings = {
  openIn: 'tab',
  theme: 'system',
  customCss: '',
  density: 'comfortable',
  showUrls: { tab: true, popup: false },
  showTitles: { tab: true, popup: true },
  confirm: 'always',
  bookmarkView: 'both',
  seenHelp: false,
};

const KEY = 'settings';

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
  const settings = { ...DEFAULTS, ...stored, showUrls: { ...DEFAULTS.showUrls, ...stored?.showUrls },
    showTitles: { ...DEFAULTS.showTitles, ...stored?.showTitles },
  };
  if (settings.density !== 'compact') settings.density = 'comfortable';
  if (settings.confirm !== 'simple') settings.confirm = 'always';
  if (!['both', 'titles', 'urls'].includes(settings.bookmarkView)) settings.bookmarkView = 'both';
  if (settings.theme !== SYSTEM_THEME.id && !themeById(settings.theme)) settings.theme = DEFAULTS.theme;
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
  if (!doc.getElementById('tb-themes')) {
    const themes = doc.createElement('style');
    themes.id = 'tb-themes';
    themes.textContent = themeCss();
    doc.head.prepend(themes);
  }
  doc.documentElement.dataset.theme = settings.theme;
  doc.documentElement.dataset.density = settings.density;
  let style = doc.getElementById('tb-custom-css') as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = 'tb-custom-css';
    doc.head.append(style);
  }
  style.textContent = settings.customCss;
}
