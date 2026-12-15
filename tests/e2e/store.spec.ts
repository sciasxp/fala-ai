import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { launch, type Harness } from './harness';

// Imagens da ficha da Chrome Web Store em docs/loja/: três screenshots 1280×800 e a promo pequena 440×280.
// Fica fora do `npm run test:e2e`; rode com `npm run loja`.
test.skip(!process.env.LOJA, 'só com LOJA=1');

const OUT = 'docs/loja';
const DARK = 'body { background: #0D1117; color: #C9D1D9; } header { border-color: #30363D; }';

let h: Harness;
test.beforeAll(async () => {
  h = await launch('pt-BR');
  await h.sw.evaluate(() => chrome.storage.local.set({ hintAltClick: true })); // sem o balão da dica de ⌥-clique
});
test.afterAll(async () => {
  await h?.close();
});

/** Abre a demo, começa a ler e espera o destaque chegar ao meio da primeira frase do texto. */
async function reading(css?: string) {
  const page = await h.ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const url = `${h.base}demo.html`;
  await page.goto(url);
  if (css) await page.addStyleTag({ content: css });
  await h.runInTab(url, { type: 'toggle' });
  const host = page.locator('#fala-ai-host');
  const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as { i: number; wordEvents: number };
  await expect.poll(async () => (await state()).i, { timeout: 20_000 }).toBe(1);
  const atStart = (await state()).wordEvents;
  await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(atStart + 5);
  return { page, host };
}

/** Espera as transições do player terminarem: no meio delas o texto sai cortado e a pílula esmaecida. */
async function settle(host: ReturnType<Page['locator']>) {
  await host.locator('.dock').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
}

test('1: lendo com a frase e a palavra destacadas', async () => {
  const { page, host } = await reading();
  await host.getByRole('button', { name: 'Pausar' }).hover(); // a pílula recolhida abre com o ponteiro
  await expect(host.locator('.dock')).not.toHaveClass(/collapsed/);
  await settle(host);
  await page.screenshot({ path: `${OUT}/1-lendo.png` });
  await page.close();
});

test('2: Ajustes com vozes, velocidade e leitura', async () => {
  const { page, host } = await reading();
  await host.getByRole('button', { name: 'Pausar' }).click();
  await host.getByRole('button', { name: 'Ajustes' }).click();
  await expect(host.getByRole('dialog', { name: 'Ajustes' })).toBeVisible();
  await host.getByRole('slider', { name: 'Volume' }).fill('1'); // o harness zera o volume; pausado, não toca
  await settle(host);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}/2-ajustes.png` });
  await page.close();
});

test('3: site escuro', async () => {
  const { page, host } = await reading(DARK);
  await host.getByRole('button', { name: 'Pausar' }).hover();
  await expect(host.locator('.dock')).not.toHaveClass(/collapsed/);
  await settle(host);
  await page.screenshot({ path: `${OUT}/3-site-escuro.png` });
  await page.close();
});

test('promo 440×280', async () => {
  const icon = await readFile('assets/icon.svg', 'utf8');
  const page = await h.ctx.newPage();
  await page.setViewportSize({ width: 440, height: 280 });
  await page.setContent(`<!doctype html><meta charset="utf-8">
<style>
  html, body { margin: 0; width: 440px; height: 280px; overflow: hidden; }
  body { background: #F7F3E8; color: #1C1A16; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    display: flex; flex-direction: column; justify-content: center; padding: 0 40px; box-sizing: border-box; gap: 18px; }
  .brand { display: flex; align-items: center; gap: 16px; }
  .brand svg { width: 64px; height: 64px; }
  h1 { margin: 0; font: 600 40px/1.2 ui-serif, 'Iowan Old Style', Palatino, Georgia, serif; }
  p { margin: 0; font-size: 21px; line-height: 1.35; color: #5C584C; }
  mark { background: rgba(11, 122, 85, .16); color: #1C1A16; border-radius: 6px; padding: 0 4px; box-shadow: inset 0 -3px #0B7A55; }
  b { background: #0B7A55; color: #FFFFFF; border-radius: 6px; padding: 0 4px; font-weight: 600; }
</style>
<div class="brand">${icon}<h1>Fala Aí</h1></div>
<p><mark>Ouça qualquer página em <b>voz</b> alta,</mark> com a frase e a palavra destacadas.</p>`);
  await page.screenshot({ path: `${OUT}/promo-440x280.png` });
  await page.close();
});
