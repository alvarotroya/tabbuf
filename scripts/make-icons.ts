// Renders scripts/icon.svg (and scripts/icon-16.svg for the smallest size) to
// public/icon/{16,32,48,128}.png, and scripts/promo.html to the store's promotional tile
// store/promo-440x280.png, with Chromium. Run with `pnpm icons`.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const svg = (name: string) => readFileSync(path.join(root, 'scripts', name), 'utf8');

// Store listings expect 96x96 of artwork inside 16 px of transparent padding;
// the toolbar sizes use the whole square.
const targets = [
  { size: 16, art: 16, source: svg('icon-16.svg') },
  { size: 32, art: 32, source: svg('icon.svg') },
  { size: 48, art: 48, source: svg('icon.svg') },
  { size: 128, art: 96, source: svg('icon.svg') },
];

const browser = await chromium.launch();
try {
  for (const { size, art, source } of targets) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const pad = (size - art) / 2;
    await page.setContent(
      `<body style="margin:0;padding:${pad}px;background:transparent">` +
        source.replace('<svg ', `<svg width="${art}" height="${art}" style="display:block" `) +
        '</body>',
    );
    await page.screenshot({ path: path.join(root, 'public/icon', `${size}.png`), omitBackground: true });
    await page.close();
  }
  const promo = await browser.newPage({ viewport: { width: 440, height: 280 }, deviceScaleFactor: 1 });
  await promo.setContent(svg('promo.html').replace('{{icon}}', svg('icon.svg')));
  await promo.screenshot({ path: path.join(root, 'store/promo-440x280.png') });
  await promo.close();
} finally {
  await browser.close();
}
