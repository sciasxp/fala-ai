import { expect, test } from '@playwright/test';
import { launch, type Harness } from './harness';

// Gera docs/screenshot.png para o README: o player aberto e o destaque no meio de uma frase.
// Fica fora do `npm run test:e2e` para não reescrever a imagem a cada rodada; rode com `npm run screenshot`.
test.skip(!process.env.SCREENSHOT, 'só com SCREENSHOT=1');

let h: Harness;
test.beforeAll(async () => {
  h = await launch('pt-BR');
  await h.sw.evaluate(() => chrome.storage.local.set({ hintAltClick: true })); // sem o balão da dica de ⌥-clique na imagem
});
test.afterAll(async () => {
  await h?.close();
});

test('screenshot do README', async () => {
  const page = await h.ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const url = `${h.base}demo.html`;
  await page.goto(url);
  await h.runInTab(url, { type: 'toggle' });
  const host = page.locator('#fala-ai-host');
  const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as { i: number; wordEvents: number };
  // Frase 0 é o título; a 1 abre o primeiro parágrafo. Algumas palavras dentro dela: o destaque fica no meio da frase.
  await expect.poll(async () => (await state()).i, { timeout: 20_000 }).toBe(1);
  const atStart = (await state()).wordEvents;
  await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(atStart + 5);
  // Durante a fala a pílula recolhe; o ponteiro sobre ela a abre. O host em si não tem caixa: o hover vai no play.
  await host.getByRole('button', { name: 'Pausar' }).hover();
  await expect(host.locator('.dock')).not.toHaveClass(/collapsed/);
  // Espera as transições de largura e opacidade terminarem: no meio delas o texto sai cortado e a pílula esmaecida.
  await host.locator('.dock').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  await page.screenshot({ path: 'docs/screenshot.png' });
  await page.close();
});
