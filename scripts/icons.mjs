// Gera public/icon/<tamanho>.png a partir de assets/icon.svg usando o Chromium do Playwright.
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const svg = await readFile(new URL('../assets/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  // No de 128 px o Chrome pede 16 px de margem transparente (desenho de 96 px).
  const pad = size === 128 ? 16 : 0;
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;margin:${pad}px;width:${size - 2 * pad}px;height:${size - 2 * pad}px}</style>${svg}`);
  await page.screenshot({ path: new URL(`../public/icon/${size}.png`, import.meta.url).pathname, omitBackground: true });
  await page.close();
}
// App contêiner do Safari: ícone do Mac (desenho de 824 em 1024, como na grade da Apple) e o da tela do app.
const app = new URL('../safari/FalaAi/FalaAi/', import.meta.url).pathname;
const mac = [16, 32, 128, 256, 512].flatMap((s) => [[s, 1], [s, 2]]).map(([s, k]) => ({ size: s * k, file: `Assets.xcassets/AppIcon.appiconset/mac-icon-${s}@${k}x.png` }));
for (const { size, file } of [...mac, { size: 256, file: 'Resources/Icon.png' }]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const pad = (size * 100) / 1024;
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;margin:${pad}px;width:${size - 2 * pad}px;height:${size - 2 * pad}px}</style>${svg}`);
  await page.screenshot({ path: app + file, omitBackground: true });
  await page.close();
}
await browser.close();
console.log('ícones gerados');
