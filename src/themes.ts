/**
 * Colour themes. Most follow the palettes of popular Neovim colour schemes. Each theme sets
 * the --tb-* colour variables; sizes and fonts live in src/styles/themes.css.
 */

export interface Palette {
  bg: string;
  /** Dialogs and panels. */
  surface: string;
  fg: string;
  /** URLs, hints, status line. */
  muted: string;
  border: string;
  accent: string;
  /** Group header text. */
  header: string;
  cursor: string;
  selection: string;
  activeLine: string;
  search: string;
  error: string;
  errorBg: string;
  /** New lines (tabs to open). */
  new: string;
  /** Duplicate marks. */
  dup: string;
  overlay: string;
}

export interface Theme {
  id: string;
  label: string;
  kind: 'light' | 'dark';
  palette: Palette;
}

const DARK_OVERLAY = 'rgb(0 0 0 / 0.55)';
const LIGHT_OVERLAY = 'rgb(0 0 0 / 0.3)';

export const THEMES: Theme[] = [
  {
    id: 'light',
    label: 'Light',
    kind: 'light',
    palette: {
      bg: '#fbfbfa', surface: '#ffffff', fg: '#24292f', muted: '#6b737d', border: '#e4e8ec',
      accent: '#0969da', header: '#24292f', cursor: '#0969da', selection: '#b6d7ff',
      activeLine: 'rgb(9 105 218 / 0.07)', search: 'rgb(249 171 0 / 0.35)', error: '#cf222e',
      errorBg: '#ffebe9', new: '#1a7f37', dup: '#bc4c00', overlay: 'rgb(0 0 0 / 0.35)',
    },
  },
  {
    id: 'dark',
    label: 'Dark',
    kind: 'dark',
    palette: {
      bg: '#16181d', surface: '#1d2027', fg: '#d6dbe1', muted: '#808892', border: '#2a2e36',
      accent: '#58a6ff', header: '#e6edf3', cursor: '#58a6ff', selection: '#264f78',
      activeLine: 'rgb(88 166 255 / 0.08)', search: 'rgb(249 171 0 / 0.3)', error: '#ff7b72',
      errorBg: '#3c1618', new: '#56d364', dup: '#f0883e', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'tokyonight',
    label: 'Tokyo Night',
    kind: 'dark',
    palette: {
      bg: '#1a1b26', surface: '#16161e', fg: '#c0caf5', muted: '#7b82a8', border: '#292e42',
      accent: '#7aa2f7', header: '#bb9af7', cursor: '#c0caf5', selection: '#283457',
      activeLine: '#292e42', search: 'rgb(61 89 161 / 0.6)', error: '#f7768e',
      errorBg: '#3a2030', new: '#9ece6a', dup: '#ff9e64', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'tokyonight-day',
    label: 'Tokyo Night Day',
    kind: 'light',
    palette: {
      bg: '#e1e2e7', surface: '#e9e9ed', fg: '#3760bf', muted: '#536297', border: '#c4c8da',
      accent: '#2e7de9', header: '#9854f1', cursor: '#3760bf', selection: '#b7c1e3',
      activeLine: '#d0d5e3', search: 'rgb(46 125 233 / 0.2)', error: '#be254e',
      errorBg: '#f2d4dc', new: '#4b6b2f', dup: '#965000', overlay: LIGHT_OVERLAY,
    },
  },
  {
    id: 'catppuccin',
    label: 'Catppuccin Mocha',
    kind: 'dark',
    palette: {
      bg: '#1e1e2e', surface: '#181825', fg: '#cdd6f4', muted: '#9399b2', border: '#313244',
      accent: '#89b4fa', header: '#cba6f7', cursor: '#f5e0dc', selection: '#45475a',
      activeLine: 'rgb(137 180 250 / 0.07)', search: 'rgb(249 226 175 / 0.25)', error: '#f38ba8',
      errorBg: '#3e2637', new: '#a6e3a1', dup: '#fab387', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'catppuccin-latte',
    label: 'Catppuccin Latte',
    kind: 'light',
    palette: {
      bg: '#eff1f5', surface: '#e6e9ef', fg: '#4c4f69', muted: '#65687d', border: '#ccd0da',
      accent: '#1e66f5', header: '#8839ef', cursor: '#dc8a78', selection: '#bcc0cc',
      activeLine: 'rgb(30 102 245 / 0.07)', search: 'rgb(223 142 29 / 0.25)', error: '#d00f38',
      errorBg: '#f7d6dc', new: '#33831f', dup: '#c94f06', overlay: LIGHT_OVERLAY,
    },
  },
  {
    id: 'kanagawa',
    label: 'Kanagawa Wave',
    kind: 'dark',
    palette: {
      bg: '#1f1f28', surface: '#16161d', fg: '#dcd7ba', muted: '#8a8980', border: '#2a2a37',
      accent: '#7e9cd8', header: '#957fb8', cursor: '#c8c093', selection: '#2d4f67',
      activeLine: '#2a2a37', search: 'rgb(45 79 103 / 0.8)', error: '#e46876',
      errorBg: '#43242b', new: '#98bb6c', dup: '#ffa066', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'rose-pine',
    label: 'Rosé Pine',
    kind: 'dark',
    palette: {
      bg: '#191724', surface: '#1f1d2e', fg: '#e0def4', muted: '#908caa', border: '#26233a',
      accent: '#9ccfd8', header: '#c4a7e7', cursor: '#ebbcba', selection: '#403d52',
      activeLine: '#21202e', search: 'rgb(246 193 119 / 0.25)', error: '#eb6f92',
      errorBg: '#3a2135', new: '#9ccfd8', dup: '#f6c177', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'rose-pine-dawn',
    label: 'Rosé Pine Dawn',
    kind: 'light',
    palette: {
      bg: '#faf4ed', surface: '#fffaf3', fg: '#575279', muted: '#6f6c87', border: '#f2e9e1',
      accent: '#286983', header: '#907aa9', cursor: '#d7827e', selection: '#dfdad9',
      activeLine: '#f4ede8', search: 'rgb(234 157 52 / 0.25)', error: '#a2596e',
      errorBg: '#f6dfe1', new: '#286983', dup: '#b4631c', overlay: LIGHT_OVERLAY,
    },
  },
  {
    id: 'gruvbox',
    label: 'Gruvbox Dark',
    kind: 'dark',
    palette: {
      bg: '#282828', surface: '#32302f', fg: '#ebdbb2', muted: '#a89984', border: '#3c3836',
      accent: '#83a598', header: '#fabd2f', cursor: '#fe8019', selection: '#504945',
      activeLine: 'rgb(235 219 178 / 0.06)', search: 'rgb(250 189 47 / 0.3)', error: '#fb6856',
      errorBg: '#442321', new: '#b8bb26', dup: '#fe8019', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'gruvbox-light',
    label: 'Gruvbox Light',
    kind: 'light',
    palette: {
      bg: '#fbf1c7', surface: '#f9f5d7', fg: '#3c3836', muted: '#776b60', border: '#ebdbb2',
      accent: '#076678', header: '#b57614', cursor: '#af3a03', selection: '#d5c4a1',
      activeLine: 'rgb(60 56 54 / 0.06)', search: 'rgb(181 118 20 / 0.25)', error: '#9d0006',
      errorBg: '#f4d6c4', new: '#79740e', dup: '#af3a03', overlay: LIGHT_OVERLAY,
    },
  },
  {
    id: 'onedark',
    label: 'One Dark',
    kind: 'dark',
    palette: {
      bg: '#282c34', surface: '#21252b', fg: '#abb2bf', muted: '#90949d', border: '#3e4452',
      accent: '#61afef', header: '#c678dd', cursor: '#528bff', selection: '#3e4452',
      activeLine: '#2c313c', search: 'rgb(229 192 123 / 0.25)', error: '#e1727b',
      errorBg: '#45282d', new: '#98c379', dup: '#d19a66', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'everforest',
    label: 'Everforest Dark',
    kind: 'dark',
    palette: {
      bg: '#2d353b', surface: '#343f44', fg: '#d3c6aa', muted: '#9faaa2', border: '#475258',
      accent: '#7fbbb3', header: '#a7c080', cursor: '#d3c6aa', selection: '#543a48',
      activeLine: '#343f44', search: 'rgb(219 188 127 / 0.25)', error: '#e98e90',
      errorBg: '#4c3743', new: '#a7c080', dup: '#e69875', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'nightfox',
    label: 'Nightfox',
    kind: 'dark',
    palette: {
      bg: '#192330', surface: '#131a24', fg: '#cdcecf', muted: '#8a96a8', border: '#29394f',
      accent: '#719cd6', header: '#9d79d6', cursor: '#cdcecf', selection: '#2b3b51',
      activeLine: '#212e3f', search: 'rgb(219 192 116 / 0.25)', error: '#d16983',
      errorBg: '#3a2534', new: '#81b29a', dup: '#f4a261', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'dracula',
    label: 'Dracula',
    kind: 'dark',
    palette: {
      bg: '#282a36', surface: '#21222c', fg: '#f8f8f2', muted: '#8a93bf', border: '#44475a',
      accent: '#bd93f9', header: '#ff79c6', cursor: '#f8f8f2', selection: '#44475a',
      activeLine: 'rgb(68 71 90 / 0.6)', search: 'rgb(241 250 140 / 0.25)', error: '#ff5757',
      errorBg: '#4a2a35', new: '#50fa7b', dup: '#ffb86c', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'nord',
    label: 'Nord',
    kind: 'dark',
    palette: {
      bg: '#2e3440', surface: '#343b48', fg: '#d8dee9', muted: '#9ca4b7', border: '#3b4252',
      accent: '#88c0d0', header: '#81a1c1', cursor: '#88c0d0', selection: '#434c5e',
      activeLine: 'rgb(136 192 208 / 0.07)', search: 'rgb(235 203 139 / 0.3)', error: '#d49399',
      errorBg: '#45343d', new: '#a3be8c', dup: '#d08770', overlay: 'rgb(0 0 0 / 0.5)',
    },
  },
  {
    id: 'solarized-dark',
    label: 'Solarized Dark',
    kind: 'dark',
    palette: {
      bg: '#002b36', surface: '#073642', fg: '#93a1a1', muted: '#8a9c9e', border: '#073642',
      accent: '#268bd2', header: '#b58900', cursor: '#93a1a1', selection: '#0d4655',
      activeLine: 'rgb(7 54 66 / 0.8)', search: 'rgb(181 137 0 / 0.3)', error: '#e87674',
      errorBg: '#3b2a2a', new: '#859900', dup: '#cb4b16', overlay: DARK_OVERLAY,
    },
  },
  {
    id: 'solarized-light',
    label: 'Solarized Light',
    kind: 'light',
    palette: {
      bg: '#fdf6e3', surface: '#fffbef', fg: '#586e75', muted: '#667374', border: '#eee8d5',
      accent: '#268bd2', header: '#b58900', cursor: '#268bd2', selection: '#e6dfc8',
      activeLine: 'rgb(38 139 210 / 0.06)', search: 'rgb(181 137 0 / 0.25)', error: '#d3302d',
      errorBg: '#f8e3d8', new: '#6b7a00', dup: '#cb4b16', overlay: LIGHT_OVERLAY,
    },
  },
];

/** Not a palette: light or dark following the system setting. */
export const SYSTEM_THEME = { id: 'system', label: 'System light/dark' } as const;

export function themeById(id: string): Theme | undefined {
  return THEMES.find((t) => t.id === id);
}

function variables(p: Palette): string {
  const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return Object.entries(p)
    .map(([k, v]) => `--tb-${kebab(k)}: ${v};`)
    .join(' ');
}

/**
 * CSS for all themes. Rules are wrapped in :where() so they carry no specificity: a plain
 * `:root { --tb-accent: … }` in the user's custom CSS always wins.
 */
export function themeCss(): string {
  const light = themeById('light')!;
  const dark = themeById('dark')!;
  const rules = THEMES.map(
    (t) => `:where(:root[data-theme='${t.id}']) { color-scheme: ${t.kind}; ${variables(t.palette)} }`,
  );
  rules.unshift(`:where(:root) { color-scheme: light; ${variables(light.palette)} }`);
  rules.push(
    `@media (prefers-color-scheme: dark) { :where(:root[data-theme='system']) { color-scheme: dark; ${variables(dark.palette)} } }`,
  );
  return rules.join('\n');
}
