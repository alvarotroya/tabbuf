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

const OPEN_IN: readonly OpenIn[] = ['tab', 'popup'];
const VIEWS: readonly View[] = ['both', 'titles', 'urls'];

/** An object's fields, or an empty record for anything else. */
function fieldsOf(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

const oneOf = <T>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

function perEditor(v: unknown, fallback: Record<OpenIn, boolean>): Record<OpenIn, boolean> {
  const f = fieldsOf(v);
  return { tab: bool(f.tab, fallback.tab), popup: bool(f.popup, fallback.popup) };
}

/**
 * Whatever is in storage, made into settings the code can trust: each field of the wrong
 * type or with an unknown value falls back to its default, and unknown fields are dropped.
 */
export function normalizeSettings(raw: unknown): Settings {
  const f = fieldsOf(raw);
  const theme = typeof f.theme === 'string' && (f.theme === SYSTEM_THEME.id || themeById(f.theme)) ? f.theme : DEFAULTS.theme;
  return {
    openIn: oneOf(f.openIn, OPEN_IN, DEFAULTS.openIn),
    theme,
    customCss: typeof f.customCss === 'string' ? f.customCss : DEFAULTS.customCss,
    density: oneOf<Density>(f.density, ['comfortable', 'compact'], DEFAULTS.density),
    showUrls: perEditor(f.showUrls, DEFAULTS.showUrls),
    showTitles: perEditor(f.showTitles, DEFAULTS.showTitles),
    bookmarkView: oneOf(f.bookmarkView, VIEWS, DEFAULTS.bookmarkView),
    confirm: oneOf<ConfirmMode>(f.confirm, ['always', 'simple'], DEFAULTS.confirm),
    seenHelp: bool(f.seenHelp, DEFAULTS.seenHelp),
  };
}

export async function loadSettings(): Promise<Settings> {
  return normalizeSettings((await chrome.storage.local.get(KEY))[KEY]);
}

let saving: Promise<unknown> = Promise.resolve();

/**
 * Change some settings. Saves run one after another, so two close together cannot read the
 * same old settings and drop each other's change.
 */
export function saveSettings(changes: Partial<Settings>): Promise<Settings> {
  const next = saving.then(async () => {
    const settings = { ...(await loadSettings()), ...changes };
    await chrome.storage.local.set({ [KEY]: settings });
    return settings;
  });
  saving = next.catch(() => {});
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
