import { describe, expect, it } from 'vitest';
import { THEMES, themeCss } from '../../src/themes';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}

describe('themes', () => {
  it('have unique ids', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
  });

  it.each(THEMES.map((t) => [t.id, t] as const))('%s has readable text', (_id, t) => {
    const p = t.palette;
    expect(contrast(p.fg, p.bg)).toBeGreaterThanOrEqual(4.5);
    // WCAG AA for normal text: URLs, hints and the status line are muted, and small (#55).
    // Muted and error text also sits on the surface of dialogs, help and the options page.
    for (const back of [p.bg, p.surface]) {
      expect(contrast(p.muted, back)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.error, back)).toBeGreaterThanOrEqual(4.5);
    }
    // The inline planning error is drawn on its line's error background.
    expect(contrast(p.error, p.errorBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.new, p.bg)).toBeGreaterThanOrEqual(3);
  });

  it('generate CSS without specificity, so custom CSS wins', () => {
    const css = themeCss();
    expect(css).toContain(":where(:root[data-theme='tokyonight'])");
    expect(css).not.toMatch(/(^|\n):root\[/);
  });
});
