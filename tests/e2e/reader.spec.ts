import { expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, type Harness } from './harness';

interface ReaderState {
  i: number; n: number; playing: boolean; paused: boolean; wordEvents: number;
  latencyMs: number | null; stalls: number; error: string | null; voiceName: string; loading: boolean; uttId: number;
  tone: 'light' | 'dark'; download: string; notice: string | null;
}

let h: Harness;
let ctx: BrowserContext;
let sw: Worker;
let base: string;
const runInTab = (url: string, msg: object) => h.runInTab(url, msg);

test.beforeAll(async () => {
  h = await launch('pt-BR');
  ({ ctx, sw, base } = h);
});

test.afterAll(async () => {
  await h?.close();
});

async function openAndToggle(
  file: string,
  { msg = { type: 'toggle' }, beforeRun }: { msg?: object; beforeRun?: (page: Page) => Promise<void> } = {},
): Promise<{ page: Page; state: () => Promise<ReaderState>; text: string }> {
  const page = await ctx.newPage();
  const url = base + file;
  await page.goto(url);
  await beforeRun?.(page);
  await runInTab(url, msg);
  const host = page.locator('#fala-ai-host');
  const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as ReaderState;
  // O player aparece antes de as vozes carregarem; o texto só existe depois disso.
  await expect.poll(async () => (await state()).loading, { timeout: 10_000 }).toBe(false);
  const text = (await host.getAttribute('data-text')) ?? '';
  return { page, state, text };
}

// Durante a fala a pílula recolhe e o ✕ fica sem largura; o foco nele abre a pílula de novo.
const close = async (page: Page) => {
  const btn = page.locator('#fala-ai-host').getByRole('button', { name: 'Fechar e parar a leitura' });
  await btn.focus();
  await btn.click();
};

// Seleciona do início de `from` ao fim de `to` (trechos de texto da página).
const selectText = (from: string, to: string) => async (page: Page) => {
  await page.evaluate(
    ([a, b]) => {
      const find = (needle: string) => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const at = (n as Text).data.indexOf(needle);
          if (at >= 0) return { node: n, at };
        }
        throw new Error(`texto não encontrado: ${needle}`);
      };
      const start = find(a);
      const end = find(b);
      const r = document.createRange();
      r.setStart(start.node, start.at);
      r.setEnd(end.node, end.at + b.length);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
    },
    [from, to] as const,
  );
};

test('lê o artigo até o fim: palavra destacada, tempo restante e cartão de fim', async () => {
  const { page, state, text } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');

  for (const must of ['Uma tarde no parque', 'poesia brasileira', 'voltaram para casa']) expect(text).toContain(must);
  for (const mustNot of ['Início', 'Portal de Teste', 'Publicidade', 'escondido', 'Rodapé']) expect(text).not.toContain(mustNot);
  expect((await state()).n).toBe(5);

  await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0);
  // Pílula mostra o tempo que falta (texto curto: < 1 min).
  await expect(host.locator('.status')).toHaveText('Falta < 1 min');

  await expect.poll(async () => (await state()).playing, { timeout: 90_000 }).toBe(false);
  const final = await state();
  console.log('estado final:', JSON.stringify(final));
  expect(final.i).toBe(5);
  expect(final.error).toBeNull();
  expect(final.stalls).toBe(0);
  expect(final.latencyMs).not.toBeNull();
  expect(final.latencyMs!).toBeLessThan(300);

  // Fim: cartão com resumo, play vira "Ouvir de novo", passada de marca-texto no anel.
  // O "Fim da leitura" aparece uma vez na pílula; o cartão traz só o resumo. O leitor de tela ouve os dois.
  await expect(host.locator('.status')).toHaveText('Fim da leitura');
  await expect(host.locator('.message p')).toHaveText(/^5 frases ouvidas em \d+ s$/);
  await expect(host.getByRole('status')).toHaveText(/^Fim da leitura\. 5 frases ouvidas em/);
  await expect(host.locator('.ring')).toHaveClass(/done/);
  await host.getByRole('button', { name: 'Ouvir de novo' }).click();
  await expect.poll(async () => (await state()).i).toBe(0);
  await expect(host.locator('.message')).toBeHidden();
  await close(page);
  await page.close();
});

test('destaque segue o tom do site: texto claro usa os estilos de fundo escuro', async () => {
  const { page, state } = await openAndToggle('artigo.html', {
    beforeRun: (p) => p.addStyleTag({ content: 'body { background: #0D1117; color: #C9D1D9; }' }).then(() => {}),
  });
  await expect.poll(async () => (await state()).playing).toBe(true);
  expect((await state()).tone).toBe('dark');
  await page.addStyleTag({ content: 'body { background: #fff; color: #222; }' }); // o site volta ao claro
  await page.getByText('Quando a noite chegou').click({ modifiers: ['Alt'] }); // próxima frase mede o tom de novo
  await expect.poll(async () => (await state()).tone).toBe('light');
  await close(page);
  await page.close();
});

test('extração ignora nota, infobox, citações, edição e figura; separa itens', async () => {
  const { page, text } = await openAndToggle('wiki.html');
  await close(page); // só interessa a extração

  // Espaços internos vêm da formatação do HTML; o que importa são os blocos e o conteúdo.
  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  expect(lines).toEqual([
    'Língua portuguesa',
    'A língua portuguesa é uma língua românica flexiva. É falada por cerca de 260 milhões de pessoas.',
    'A área ao quadrado mede 10 m2 no exemplo.',
    'Brasil',
    'Portugal',
    'Primeira linha',
    'Segunda linha',
    'Galego',
    'Mirandês',
  ]);
  await page.close();
});

test('extração lê a matéria e não os cards de <article> relacionados', async () => {
  const { page, text } = await openAndToggle('portal.html');
  await close(page);

  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  expect(lines).toEqual([
    'Navegadores rivais na UE',
    'Por Redação',
    'Empresas como Mozilla e Vivaldi criticam as regras da Apple para navegadores rivais na União Europeia.',
    'A coalizão afirma que as exigências técnicas impedem a concorrência real entre os navegadores no iPhone.',
  ]);
  await page.close();
});

test('extração lê o título que fica fora do <article> do corpo, sem o resumo recolhido', async () => {
  const { page, text } = await openAndToggle('titulo-fora.html');
  await close(page);

  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  expect(lines).toEqual([
    'Concurso elimina candidatos por acessórios',
    'Candidatos foram excluídos por usar aliança e brincos.',
    'Dois candidatos de um concurso público para professor foram eliminados no último domingo.',
    'O edital proibia o porte de objetos metálicos durante a prova, como anéis e brincos.',
  ]);
  await page.close();
});

test('pílula: pausa, retoma e fecha devolvendo o foco', async () => {
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0);

  await host.getByRole('button', { name: 'Pausar' }).click();
  expect((await state()).paused).toBe(true);
  await host.getByRole('button', { name: 'Reproduzir' }).click();
  expect((await state()).paused).toBe(false);

  // Foco vindo da página: ao fechar, volta para o link de onde saiu.
  await page.getByRole('link', { name: 'poesia brasileira' }).focus();
  await page.keyboard.press('Tab');
  await expect(host.getByRole('button', { name: 'Pausar' })).toBeFocused();
  await close(page);
  expect((await state()).playing).toBe(false);
  await expect(page.getByRole('link', { name: 'poesia brasileira' })).toBeFocused();
  // O ✕ esconde o player de verdade (o all: initial do host já o manteve visível), e um novo "ler" o traz de volta.
  await expect(host.locator('.pill')).toBeHidden();
  await runInTab(page.url(), { type: 'toggle' });
  await expect(host.locator('.pill')).toBeVisible();
  await expect.poll(async () => (await state()).playing).toBe(true);
  await close(page); // não deixa a fala rodando para o próximo teste
  await page.close();
});

test('recolhe durante a fala: só o play no anel, esmaecido; abre ao pausar e com o teclado', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ hintAltClick: true })); // a dica seguraria a pílula aberta
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  const dock = host.locator('.dock');
  const pill = host.locator('.pill');
  const gear = host.getByRole('button', { name: 'Ajustes' });
  const opacity = () => pill.evaluate((el) => getComputedStyle(el).opacity);
  const width = async () => (await pill.boundingBox())!.width;
  await page.mouse.move(5, 5); // longe do player: o ponteiro sobre a pílula aberta a seguraria
  await expect.poll(async () => (await state()).playing).toBe(true);

  await expect(dock).toHaveClass(/collapsed/, { timeout: 10_000 });
  await expect(host.locator('.status')).toBeHidden();
  await expect(gear).toBeHidden();
  await expect(host.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await expect.poll(width).toBeLessThanOrEqual(64); // ao fim da animação
  await expect.poll(opacity).toBe('0.75');
  // O anel continua andando recolhido.
  const bar = host.getByRole('progressbar');
  const before = Number(await bar.getAttribute('aria-valuenow'));
  await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow')), { timeout: 30_000 }).toBeGreaterThan(before);
  await expect(dock).toHaveClass(/collapsed/);

  // O cursor que só cruza o canto não abre a pílula.
  const playBefore = await host.locator('.play').boundingBox();
  await page.mouse.move(playBefore!.x + 22, playBefore!.y + 22);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  await expect(dock).toHaveClass(/collapsed/);

  // Hover abre a pílula, e o play continua sob o cursor; ao sair, recolhe de novo.
  await host.getByRole('button', { name: 'Pausar' }).hover();
  await expect(dock).not.toHaveClass(/collapsed/);
  await expect(gear).toBeVisible();
  await expect.poll(opacity).toBe('1');
  await expect.poll(width).toBeGreaterThan(200); // ao fim da animação
  const playAfter = (await host.locator('.play').boundingBox())!;
  expect(Math.abs(playAfter.x - playBefore!.x)).toBeLessThan(1);
  await page.mouse.move(5, 5);
  await expect(dock).toHaveClass(/collapsed/, { timeout: 5_000 });

  // Teclado (⌥⇧P) abre a pílula; sair dela recolhe de novo.
  await runInTab(page.url(), { type: 'focus' });
  await expect(dock).not.toHaveClass(/collapsed/);
  await expect(gear).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(host.getByRole('button', { name: 'Próxima frase' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(host.getByRole('button', { name: 'Frase anterior' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(gear).toBeFocused();
  await page.getByRole('heading', { name: 'Portal de Teste' }).click();
  await expect(dock).toHaveClass(/collapsed/, { timeout: 5_000 });

  // Pausar abre a pílula com o tempo restante. O play fica na ponta do canto: o segundo clique cai nele de novo.
  const playBox = async () => (await host.locator('.play').boundingBox())!;
  const atCorner = await playBox();
  await host.getByRole('button', { name: 'Pausar' }).click();
  await expect(dock).not.toHaveClass(/collapsed/);
  await expect(host.locator('.status')).toBeVisible();
  await expect.poll(async () => (await pill.boundingBox())!.width).toBeGreaterThan(200); // ao fim da animação
  expect(Math.abs((await playBox()).x - atCorner.x)).toBeLessThan(1);
  await host.getByRole('button', { name: 'Reproduzir' }).click({ position: { x: 22, y: 22 } });
  await expect.poll(async () => (await state()).paused).toBe(false);
  await close(page);
  await page.close();
});

test('"Ler seleção" lê só o trecho selecionado', async () => {
  const { page, state } = await openAndToggle('artigo.html', {
    msg: { type: 'read-selection', mode: 'only' },
    beforeRun: selectText('Ana trouxe', 'para os amigos.'),
  });
  expect((await state()).n).toBe(1);
  await expect.poll(async () => (await state()).playing, { timeout: 30_000 }).toBe(false);
  expect((await state()).i).toBe(1);
  await page.close();
});

test('"Ler a partir daqui" começa no meio da frase e segue até o fim', async () => {
  const { page, state } = await openAndToggle('artigo.html', {
    msg: { type: 'read-selection', mode: 'from' },
    beforeRun: selectText('crianças corriam', 'crianças corriam'),
  });
  // "crianças corriam … devagar.", "Ana trouxe …", "Quando a noite …"
  expect((await state()).n).toBe(3);
  await close(page);
  await page.close();
});

test('⌥-clique num trecho pula a leitura para a frase clicada', async () => {
  const { page, state } = await openAndToggle('artigo.html');
  await expect.poll(async () => (await state()).playing).toBe(true);
  await page.getByText('Quando a noite chegou').click({ modifiers: ['Alt'] });
  // Frases: título, "O sol…", "As crianças…", "Ana…", "Quando…" → índice 4.
  await expect.poll(async () => (await state()).i).toBe(4);
  expect((await state()).playing).toBe(true);
  await close(page);
  await page.close();
});

test('rolar a página solta a leitura; próxima frase e play voltam a segui-la', async () => {
  // Um vão depois do texto deixa rolar para longe de todas as frases.
  const spacer = (page: Page) => page.evaluate(() => {
    const div = document.createElement('div');
    div.style.height = '4000px';
    document.body.append(div);
  });
  const { page, state } = await openAndToggle('artigo.html', { beforeRun: spacer });
  const host = page.locator('#fala-ai-host');
  const scrollY = () => page.evaluate(() => window.scrollY);
  const scrollAway = async () => {
    await page.mouse.move(400, 200);
    await page.mouse.wheel(0, 3000);
    await expect.poll(scrollY).toBeGreaterThan(2000);
    return scrollY();
  };
  await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0);

  // A leitura passa de frase sem puxar a página de volta.
  const away = await scrollAway();
  const at = (await state()).i;
  await expect.poll(async () => (await state()).i, { timeout: 20_000 }).toBeGreaterThan(at);
  await page.waitForTimeout(600); // a rolagem suave da leitura, se viesse, já teria começado
  expect(await scrollY()).toBe(away);

  // Pedir a próxima frase volta a seguir.
  await host.getByRole('button', { name: 'Pausar' }).hover(); // recolhida, a pílula abre com o ponteiro
  await host.getByRole('button', { name: 'Próxima frase' }).click();
  await expect.poll(scrollY).toBeLessThan(away);

  // Retomar depois de uma pausa também.
  await host.getByRole('button', { name: 'Pausar' }).click();
  const away2 = await scrollAway();
  await host.getByRole('button', { name: 'Reproduzir' }).click();
  await expect.poll(scrollY).toBeLessThan(away2);
  await close(page);
  await page.close();
});

test('segurar ⌥ com o player aberto vira o cursor num dedo', async () => {
  const { page } = await openAndToggle('artigo.html');
  const paragraph = page.getByText('Quando a noite chegou');
  const cursor = () => paragraph.evaluate((el) => getComputedStyle(el).cursor);
  await paragraph.hover();
  expect(await cursor()).toBe('auto');
  await page.keyboard.down('Alt');
  await expect.poll(cursor).toBe('pointer');
  await page.keyboard.up('Alt');
  await expect.poll(cursor).toBe('auto');
  // Player fechado: ⌥ não muda nada, o ⌥-clique só vale com ele aberto.
  await close(page);
  await page.keyboard.down('Alt');
  await paragraph.hover({ position: { x: 2, y: 2 } });
  expect(await cursor()).toBe('auto');
  await page.keyboard.up('Alt');
  await page.close();
});

const hintSaved = () => sw.evaluate(() => chrome.storage.local.get('hintAltClick'));

test('dica de ⌥-clique: aparece na primeira leitura, some ao dispensar e não volta', async () => {
  await sw.evaluate(() => chrome.storage.local.remove('hintAltClick'));
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).playing).toBe(true);
  await expect(host.locator('.message p')).toContainText('Perdeu uma frase?');
  await host.getByRole('button', { name: 'Entendi' }).click();
  await expect(host.locator('.message')).toBeHidden();
  await expect.poll(hintSaved).toEqual({ hintAltClick: true });

  await close(page);
  await runInTab(page.url(), { type: 'toggle' }); // segunda leitura: sem dica
  await expect.poll(async () => (await state()).playing).toBe(true);
  await expect(host.locator('.message')).toBeHidden();
  await close(page);
  await page.close();
});

test('usar o ⌥-clique também encerra a dica', async () => {
  await sw.evaluate(() => chrome.storage.local.remove('hintAltClick'));
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).playing).toBe(true);
  await expect(host.locator('.message p')).toContainText('Perdeu uma frase?');
  await page.getByText('Quando a noite chegou').click({ modifiers: ['Alt'] });
  await expect.poll(async () => (await state()).i).toBe(4);
  await expect(host.locator('.message')).toBeHidden();
  await expect.poll(hintSaved).toEqual({ hintAltClick: true });
  await close(page);
  await page.close();
});

test('"Ler esta página" lê a página inteira com o player já aberto em outro texto', async () => {
  const { page, state } = await openAndToggle('artigo.html', { msg: { type: 'read-selection', mode: 'only' } });
  expect((await state()).n).toBe(0);
  await runInTab(page.url(), { type: 'read-page' });
  await expect.poll(async () => (await state()).playing).toBe(true);
  expect((await state()).n).toBeGreaterThan(1);
  const host = page.locator('#fala-ai-host');
  await host.getByRole('button', { name: 'Próxima frase' }).click();
  await expect.poll(async () => (await state()).i).toBeGreaterThan(0);
  await close(page);
  await page.close();
});

test('"Ler seleção" sem texto selecionado avisa num cartão', async () => {
  const { page, state } = await openAndToggle('artigo.html', { msg: { type: 'read-selection', mode: 'only' } });
  const host = page.locator('#fala-ai-host');
  await expect(host.locator('.message p')).toHaveText('Selecione um trecho de texto da página.');
  await expect(host.getByRole('status')).toHaveText('Selecione um trecho de texto da página.'); // anunciado também
  await expect(host.getByRole('button', { name: 'Tentar de novo' })).toBeHidden(); // só no erro de "sem vozes"
  await expect(host.locator('.status')).toHaveText('Sem texto'); // pílula curta; o motivo por extenso está no cartão
  // Sem texto carregado o play não tem o que tocar; a saída é ler a página toda.
  await expect(host.getByRole('button', { name: 'Reproduzir' })).toBeDisabled();
  await host.getByRole('button', { name: 'Ler a página toda' }).click();
  await expect.poll(async () => (await state()).playing).toBe(true);
  expect((await state()).error).toBeNull();
  await expect(host.getByRole('button', { name: 'Ler a página toda' })).toBeHidden();
  await page.close();
});

test('sem o que tocar, o atalho foca a ação do cartão; Esc não esconde o único caminho de volta', async () => {
  const { page, state } = await openAndToggle('artigo.html', { msg: { type: 'read-selection', mode: 'only' } });
  const host = page.locator('#fala-ai-host');
  const action = host.getByRole('button', { name: 'Ler a página toda' });
  await runInTab(page.url(), { type: 'focus' });
  await expect(action).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(host.locator('.message')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state()).playing).toBe(true);
  await expect(host.getByRole('button', { name: 'Pausar' })).toBeFocused(); // a ação sumiu: o foco vai para o play
  await close(page);
  await page.close();
});

test('teclado não fica preso: Esc sem nada aberto devolve o foco à página; Espaço no ✕ pausa em vez de fechar', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ hintAltClick: true })); // sem o cartão da dica
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0);
  const link = page.getByRole('link', { name: 'poesia brasileira' });
  await link.focus();
  await page.keyboard.press('Tab');
  await expect(host.getByRole('button', { name: 'Pausar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
  expect((await state()).playing).toBe(true); // sair do player não para a leitura

  await host.getByRole('button', { name: 'Fechar e parar a leitura' }).focus();
  await page.keyboard.press(' ');
  await expect.poll(async () => (await state()).paused).toBe(true);
  await expect(host.locator('.pill')).toBeVisible();
  await page.keyboard.press('Enter'); // o Enter, sim, fecha
  await expect(host.locator('.pill')).toBeHidden();
  await page.close();
});

test('o Tab vai do play ao cartão; Esc fecha cartão e Ajustes com o foco na página', async () => {
  await sw.evaluate(() => chrome.storage.local.remove('hintAltClick'));
  const { page } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect(host.locator('.message')).toBeVisible();
  await runInTab(page.url(), { type: 'focus' });
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab'); // próxima, anterior, Ajustes, fechar, Entendi
  await expect(host.getByRole('button', { name: 'Entendi' })).toBeFocused();
  await page.getByRole('heading', { name: 'Portal de Teste' }).click();
  await page.keyboard.press('Escape');
  await expect(host.locator('.message')).toBeHidden();
  await expect.poll(hintSaved).toEqual({ hintAltClick: true });

  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await page.keyboard.press('Enter');
  await expect(host.getByRole('dialog', { name: 'Ajustes' })).toBeVisible();
  const link = page.getByRole('link', { name: 'poesia brasileira' });
  await link.focus();
  await page.keyboard.press('Escape');
  await expect(host.getByRole('dialog', { name: 'Ajustes' })).toBeHidden();
  await expect(link).toBeFocused(); // o foco da página não é puxado para o player
  await close(page);
  await page.close();
});

test('o download que falha oferece "Tentar de novo", que repete o download', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ e2eHf: 'http://127.0.0.1:1/', hintAltClick: true }));
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await page.keyboard.press('Enter');
  await host.getByRole('button', { name: /Baixar a voz natural recomendada, 60 MB \(Português e inglês\)/ }).click();
  await expect.poll(async () => (await state()).download).toBe('failed');
  await page.keyboard.press('Escape');
  await expect(host.locator('.message p')).toHaveText('Não deu para baixar a voz natural.');
  await host.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(host.locator('.message p')).toHaveText('Não deu para baixar a voz natural.'); // falhou de novo
  await expect.poll(async () => (await state()).download).toBe('failed');
  expect((await state()).playing).toBe(true); // a leitura anda e o cartão fica
  await host.getByRole('button', { name: 'Entendi' }).click();
  await expect(host.locator('.message')).toBeHidden();
  await sw.evaluate(() => chrome.storage.local.remove('e2eHf'));
  await close(page);
  await page.close();
});

test('Ajustes: abre da pílula, muda de lado (lembrado por site) e fecha com Esc devolvendo o foco', async () => {
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).playing).toBe(true);

  const gear = host.getByRole('button', { name: 'Ajustes' });
  await gear.focus();
  await page.keyboard.press('Enter');
  const dialog = host.getByRole('dialog', { name: 'Ajustes' });
  await expect(dialog).toBeVisible();
  await expect(gear).toHaveAttribute('aria-expanded', 'true');
  await expect(host.getByRole('combobox', { name: 'Voz' })).toBeFocused(); // pelo teclado, o foco entra no painel
  await expect(dialog.locator('.keys')).toContainText('⌥⇧P vai para o player');
  await expect(dialog.locator('.keys')).toContainText('Espaço ou ⌥⇧R pausa');

  await dialog.getByRole('button', { name: 'Mover para a esquerda' }).click();
  await expect(host.locator('.dock')).toHaveClass(/left/);

  await host.getByRole('combobox', { name: 'Voz' }).focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(gear).toBeFocused();
  expect((await state()).playing).toBe(true); // Esc fecha os Ajustes, não para a leitura

  // Clique fora também fecha.
  await gear.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(900, 100); // longe do player (que agora está à esquerda)
  await expect(dialog).toBeHidden();

  // O lado fica lembrado para o site.
  await page.reload();
  await runInTab(page.url(), { type: 'toggle' });
  await expect(host.locator('.dock')).toHaveClass(/left/);
  await sw.evaluate((hostname) => chrome.storage.local.remove(`layout:${hostname}`), new URL(page.url()).hostname);
  await close(page);
  await page.close();
});

test('cores forçadas: pílula e Ajustes com contorno, e a opção escolhida em Highlight', async () => {
  const { page } = await openAndToggle('artigo.html', { beforeRun: (p) => p.emulateMedia({ forcedColors: 'active' }) });
  const host = page.locator('#fala-ai-host');
  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await page.keyboard.press('Enter');
  const dialog = host.getByRole('dialog', { name: 'Ajustes' });
  await expect(dialog).toBeVisible();
  const border = (sel: string) => host.locator(sel).first().evaluate((e) => getComputedStyle(e).borderTopStyle);
  expect(await border('.pill')).toBe('solid');
  expect(await border('.card.settings')).toBe('solid');
  const [on, off] = await Promise.all(['true', 'false'].map((v) => host.locator(`.speeds button[aria-checked="${v}"]`).first()
    .evaluate((e) => getComputedStyle(e).backgroundColor)));
  expect(on).not.toBe(off); // a escolhida se distingue das outras
  await page.keyboard.press('Escape');
  await close(page);
  await page.close();
});

test('Ajustes não cobre a frase lida, nem no topo da página: o painel cede e rola por dentro', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ hintAltClick: true })); // sem o cartão da dica
  const { page, state } = await openAndToggle('demo.html');
  await page.setViewportSize({ width: 900, height: 700 }); // o painel inteiro teria quase a altura da janela
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).i, { timeout: 20_000 }).toBe(1);
  await host.getByRole('button', { name: 'Pausar' }).click();
  await host.getByRole('button', { name: 'Ajustes' }).click();
  const dialog = host.getByRole('dialog', { name: 'Ajustes' });
  await expect(dialog).toBeVisible();

  const covered = () => page.evaluate(() => {
    const panel = document.querySelector('#fala-ai-host')!.shadowRoot!.querySelector('.card.settings')!.getBoundingClientRect();
    const hl = CSS.highlights.get('fala-sentence') ?? CSS.highlights.get('fala-sentence-dark');
    const lines = [...(hl as unknown as Iterable<Range>)].flatMap((r) => [...r.getClientRects()]);
    return lines.length === 0 || lines.some((l) => l.right > panel.left && l.left < panel.right && l.bottom > panel.top && l.top < panel.bottom);
  });
  await expect.poll(covered).toBe(false);
  // O que não coube fica abaixo da borda esmaecida, e rolar até o fim mostra os atalhos.
  const scroller = dialog.locator('.scroll');
  await expect(scroller).toHaveClass(/more/);
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(scroller).not.toHaveClass(/more/);
  await expect(dialog.locator('.keys')).toBeInViewport();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await close(page);
  await page.close();
});

test('teclado e leitor de tela: região, teclas, velocidade e anúncios só de estado', async () => {
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect(host.getByRole('region', { name: 'Fala Aí' })).toBeVisible();
  await expect.poll(async () => (await state()).playing).toBe(true);
  await expect(host.getByRole('status')).toHaveText('Lendo');
  await expect(host.getByRole('progressbar', { name: 'Progresso da leitura' })).toHaveAttribute('aria-valuetext', /^Frase \d de 5$/);
  // O play fica ao lado da barra, não dentro dela: dentro de um progressbar o VoiceOver não o anunciaria.
  await expect(host.getByRole('progressbar').getByRole('button')).toHaveCount(0);
  await expect(host.getByRole('button', { name: /^(Pausar|Reproduzir)$/ })).toHaveCount(1);

  const before = (await state()).i;
  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await state()).i).toBe(before + 1);

  await page.keyboard.press('+');
  await host.getByRole('button', { name: 'Ajustes' }).click();
  await expect(host.getByRole('radio', { name: '1,25×' })).toHaveAttribute('aria-checked', 'true');
  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await page.keyboard.press('-');
  await expect(host.getByRole('radio', { name: '1×' })).toHaveAttribute('aria-checked', 'true');
  await expect(host.getByRole('radiogroup', { name: 'Velocidade' }).getByRole('radio')).toHaveCount(5); // 0,75× a 2×
  // Como num grupo de rádio: Home e End vão às pontas, ↑ e ↓ andam uma opção. Termina de volta em 1×.
  await host.getByRole('radio', { name: '1×' }).focus();
  await page.keyboard.press('End');
  await expect(host.getByRole('radio', { name: '2×' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await expect(host.getByRole('radio', { name: '0,75×' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(host.getByRole('radio', { name: '1×' })).toHaveAttribute('aria-checked', 'true');

  await host.getByRole('button', { name: 'Pausar' }).click();
  await expect(host.getByRole('status')).toHaveText('Pausado');
  await expect(host.getByRole('button', { name: 'Reproduzir' })).toHaveAttribute('aria-keyshortcuts', 'Space');

  // Atalho global: foca o play.
  await runInTab(page.url(), { type: 'focus' });
  await expect(host.getByRole('button', { name: 'Reproduzir' })).toBeFocused();
  await close(page);
  await page.close();
});

test('Ajustes da leitura: pausas, volume, rolagem e realce ficam guardados; setas no volume não pulam frase', async () => {
  const keys = ['pauseSentence', 'pauseParagraph', 'volume', 'autoScroll', 'wordHighlight'];
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).playing).toBe(true);
  await host.getByRole('button', { name: 'Ajustes' }).click();
  const dialog = host.getByRole('dialog', { name: 'Ajustes' });

  const sentence = dialog.getByRole('radiogroup', { name: 'Pausa entre frases' });
  await expect(sentence.getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true');
  await sentence.getByRole('radio', { name: '+0,6 s' }).click();
  await expect(sentence.getByRole('radio', { name: '+0,6 s' })).toHaveAttribute('aria-checked', 'true');
  const paragraph = dialog.getByRole('radiogroup', { name: 'Pausa entre parágrafos' });
  await paragraph.getByRole('radio', { name: 'Normal' }).focus();
  await page.keyboard.press('End');
  await expect(paragraph.getByRole('radio', { name: '+2 s' })).toHaveAttribute('aria-checked', 'true');

  await dialog.getByRole('checkbox', { name: 'Rolar a página com a leitura' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Realçar a palavra lida' }).uncheck();

  // As setas no volume mexem no volume, não na frase.
  await expect(dialog.getByRole('slider', { name: 'Volume' })).toHaveValue('0'); // o harness silencia os testes
  const before = (await state()).i;
  await dialog.getByRole('slider', { name: 'Volume' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('slider', { name: 'Volume' })).toHaveValue('0.1');
  expect((await state()).i).toBe(before);
  await page.keyboard.press('ArrowLeft');

  await expect.poll(() => sw.evaluate((k) => chrome.storage.local.get(k), keys)).toEqual({
    pauseSentence: 600, pauseParagraph: 2000, volume: 0, autoScroll: false, wordHighlight: false,
  });

  // Lembrados na próxima abertura.
  await page.reload();
  await runInTab(page.url(), { type: 'toggle' });
  await host.getByRole('button', { name: 'Ajustes' }).click();
  await expect(sentence.getByRole('radio', { name: '+0,6 s' })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('checkbox', { name: 'Realçar a palavra lida' })).not.toBeChecked();

  await sw.evaluate((k) => chrome.storage.local.remove(k), keys.filter((k) => k !== 'volume'));
  await close(page);
  await page.close();
});

test('vozes em grupos; voz de outro idioma fica lembrada só para o site', async () => {
  const { page } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await host.getByRole('button', { name: 'Ajustes' }).focus(); // a pílula pode já ter recolhido
  await host.getByRole('button', { name: 'Ajustes' }).click();
  const select = host.getByRole('combobox', { name: 'Voz' });
  const labels = () => select.locator('optgroup').evaluateAll((els) => els.map((e) => (e as HTMLOptGroupElement).label));
  // De início só o idioma da página; os outros ficam atrás da última opção.
  expect(await labels()).toEqual(['Português (destaca cada palavra)']);
  await expect(select.locator('option').last()).toHaveText('Mostrar vozes de outros idiomas…');
  await select.selectOption('__more__');
  expect(await labels()).toEqual(expect.arrayContaining(['Espanhol', 'Inglês']));
  await expect(select.locator('option', { hasText: 'Zarvox' })).toHaveCount(0); // efeito sonoro, nunca listado
  await expect(select.locator('option:checked')).toHaveText(/^Luciana \(Aprimorada, Brasil\)$/); // seleção mantida

  const english = await select.locator('optgroup[label="Inglês"] option').first().getAttribute('value');
  await select.selectOption(english!);
  const hostname = new URL(page.url()).hostname;
  const saved = await sw.evaluate((hn) => chrome.storage.local.get([`siteVoice:${hn}`, 'voice:pt']), hostname);
  expect(saved[`siteVoice:${hostname}`]).toBe(english);
  expect(saved['voice:pt']).toBeUndefined(); // a preferência de português não muda
  await sw.evaluate((hn) => chrome.storage.local.remove(`siteVoice:${hn}`), hostname);
  await close(page);
  await page.close();
});

test('página marcada em inglês com texto em português: vozes e leitura em português', async () => {
  const { page } = await openAndToggle('lang-errado.html');
  const host = page.locator('#fala-ai-host');
  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await host.getByRole('button', { name: 'Ajustes' }).click();
  const select = host.getByRole('combobox', { name: 'Voz' });
  const first = await select.locator('optgroup').first().getAttribute('label');
  expect(first).toMatch(/^Português/);
  await close(page);
  await page.close();
});

test('idioma sem voz de qualidade: só a melhor voz e a dica de como baixar outras', async () => {
  const { page } = await openAndToggle('es.html');
  const host = page.locator('#fala-ai-host');
  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await host.getByRole('button', { name: 'Ajustes' }).click();
  const select = host.getByRole('combobox', { name: 'Voz' });
  const primary = select.locator('optgroup').first().locator('option');
  const labels = await primary.allTextContents();
  const quality = /Premium|Aprimorada|Enhanced|Mejorada|Natural|Neural/i;
  if (labels.every((l) => quality.test(l))) {
    // Esta máquina tem voz de qualidade em espanhol: sem ela não há o que mostrar.
    test.skip(true, 'há voz de qualidade em espanhol instalada');
  }
  expect(labels).toHaveLength(1); // a voz padrão, sem remotas nem de personagem
  // A dica de download só existe no macOS.
  if (process.platform === 'darwin') await expect(host.getByText('As vozes Premium e Aprimoradas do macOS soam melhor.')).toBeVisible();
  await close(page);
  await page.close();
});

const removeModels = () => sw.evaluate(() => chrome.storage.local.remove(['neuralModel', 'neuralModels']));
const savedVoices = () => sw.evaluate(async () => Object.fromEntries(
  Object.entries(await chrome.storage.local.get(null)).filter(([key]) => /^(site)?voice:/i.test(key)),
));

// O modelo baixado em outra aba chega pelo storage.local; não precisa dos arquivos dele.
test('modelo baixado em outra aba: entra no seletor e sai das ofertas, sem mexer na voz nem na leitura', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ hintAltClick: true })); // sem o cartão da dica
  const { page, state } = await openAndToggle('artigo.html');
  const host = page.locator('#fala-ai-host');
  await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0);
  await host.getByRole('button', { name: 'Ajustes' }).focus();
  await page.keyboard.press('Enter');
  const select = host.getByRole('combobox', { name: 'Voz' });
  const kitten = host.getByRole('button', { name: /^Baixar a voz natural.*60 MB/ });
  const kokoro = host.getByRole('button', { name: /^Baixar a voz natural.*86 MB/ });
  await kokoro.focus(); // a oferta que continua: o foco fica nela
  const before = await state();
  const selected = await select.inputValue();
  const saved = await savedVoices();
  try {
    await sw.evaluate(() => chrome.storage.local.set({ neuralModel: 'ready', neuralModels: ['kitten'] }));
    await expect(select.locator('option[value="neural:kt_beatriz"]')).toHaveCount(1);
    await expect(kitten).toHaveCount(0);
    await expect(kokoro).toBeFocused();
    await expect(select).toHaveValue(selected);
    const after = await state();
    expect(after).toMatchObject({ voiceName: before.voiceName, playing: true, paused: false, download: 'ready' });
    expect(after.uttId - after.i).toBe(before.uttId - before.i); // nenhuma frase recomeçou

    // Pausada, a leitura não começa; a oferta com o foco some, e ele vai para o seletor.
    await host.getByRole('button', { name: 'Pausar' }).click();
    const paused = await state();
    await kokoro.focus();
    await sw.evaluate(() => chrome.storage.local.set({ neuralModel: 'ready', neuralModels: ['kitten', 'kokoro'] }));
    await expect(kokoro).toHaveCount(0);
    await expect(select).toBeFocused();
    await expect(select).toHaveValue(selected);
    expect(await state()).toMatchObject({ voiceName: before.voiceName, playing: true, paused: true, i: paused.i, uttId: paused.uttId });
    expect(await savedVoices()).toEqual(saved);
  } finally {
    await removeModels();
  }
  await close(page);
  await page.close();
});

/** Guarda tudo o que a Pílula e a região de anúncio disseram: os textos passam em 1,5 s ou menos. */
async function recordTexts(page: Page) {
  type Recorder = HTMLElement & { seen: { pill: string[]; announced: string[] } };
  const host = page.locator('#fala-ai-host');
  await host.evaluate((el) => {
    const record = (selector: string) => {
      const said: string[] = [];
      new MutationObserver((changes) => {
        for (const change of changes) for (const node of change.addedNodes) said.push(node.textContent ?? '');
      }).observe(el.shadowRoot!.querySelector(selector)!, { childList: true });
      return said;
    };
    (el as Recorder).seen = { pill: record('.status'), announced: record('[role="status"]') };
  });
  return () => host.evaluate((el) => (el as Recorder).seen);
}

/**
 * A aba com o Kitten já baixado e a leitura numa voz do sistema, e um servidor de modelos que não responde: o download
 * do Kokoro fica em andamento até `finish` mandar à aba o fim que o Motor mandaria.
 */
async function withHeldDownload(run: (t: {
  page: Page; state: () => Promise<ReaderState>; system: string; received: () => number;
  finish(msg: { type: 'downloaded' } | { type: 'download-failed'; error: string }): Promise<void>;
}) => Promise<void>) {
  let requests = 0;
  const models = http.createServer(() => void requests++);
  await new Promise<void>((r) => models.listen(0, '127.0.0.1', r));
  let page: Page | undefined;
  try {
    let system = '';
    // Num navegador recém-aberto (o que segue um teste que falhou), a lista de vozes pode ainda estar vazia.
    await expect.poll(async () => (system = await sw.evaluate(async () =>
      (await chrome.tts.getVoices()).find((v) => v.lang?.startsWith('pt') && !v.remote)?.voiceName ?? ''))).not.toBe('');
    await sw.evaluate(async ([hf, voice]) => {
      // O background só lê o `e2eHf` quando cria o offscreen.
      await chrome.offscreen.closeDocument().catch(() => {});
      // Sem os arquivos, a natural falharia como voz inicial: a leitura começa numa do sistema.
      await chrome.storage.local.set({ e2eHf: hf, neuralModel: 'ready', neuralModels: ['kitten'], 'voice:pt': voice, hintAltClick: true });
    }, [`http://127.0.0.1:${(models.address() as AddressInfo).port}/`, system] as const);
    const opened = await openAndToggle('artigo.html');
    page = opened.page;
    const url = page.url();
    await expect.poll(async () => (await opened.state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0);
    expect((await opened.state()).voiceName).toBe(system);
    await run({
      page, state: opened.state, system, received: () => requests,
      finish: (msg) => sw.evaluate(async ([u, m]) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === u);
        await chrome.tabs.sendMessage(tab!.id!, { type: 'engine', msg: { from: 'fala-engine', ...m } });
      }, [url, msg] as const),
    });
  } finally {
    await page?.close();
    await sw.evaluate(async () => {
      await chrome.offscreen.closeDocument().catch(() => {});
      await chrome.storage.local.remove(['e2eHf', 'neuralModel', 'neuralModels', 'voice:pt', 'voice:es', 'voice:en']);
    });
    models.closeAllConnections();
    models.close();
  }
}

const FAILED = 'Não deu para baixar a voz natural.';
const READY = 'Voz natural pronta';

test('download que falha com outro modelo já baixado: só a falha, sem "Voz natural pronta"', async () => {
  await withHeldDownload(async ({ page, state, received, finish }) => {
    const host = page.locator('#fala-ai-host');
    await host.getByRole('button', { name: 'Ajustes' }).focus();
    await page.keyboard.press('Enter');
    const seen = await recordTexts(page);
    await host.getByRole('button', { name: /^Baixar a voz natural.*86 MB/ }).click();
    await expect.poll(received).toBeGreaterThan(0);
    await finish({ type: 'download-failed', error: 'sem rede' });
    await expect.poll(async () => (await state()).notice).toBe('downloadFailed');

    await expect(host.getByRole('status')).toHaveText(FAILED);
    expect((await seen()).announced).toContain(FAILED);
    expect((await seen()).announced).not.toContain(READY);
    expect((await seen()).pill).not.toContain(READY);
    await expect(host.locator('.status')).not.toHaveText(READY);
    await expect(host.locator('.message')).toBeHidden(); // com os Ajustes abertos, o cartão espera
    await page.keyboard.press('Escape');
    await expect(host.locator('.message p')).toHaveText(FAILED);
  });
});

test('download que dá certo depois de um que falhou confirma, com o aviso ainda sem dispensar', async () => {
  await withHeldDownload(async ({ page, state, system, received, finish }) => {
    const host = page.locator('#fala-ai-host');
    await host.getByRole('button', { name: 'Ajustes' }).focus();
    await page.keyboard.press('Enter');
    const select = host.getByRole('combobox', { name: 'Voz' });
    await select.selectOption('neural:pf_dora');
    await expect.poll(received).toBeGreaterThan(0);
    await finish({ type: 'download-failed', error: 'sem rede' });
    await expect.poll(async () => (await state()).notice).toBe('downloadFailed');
    expect((await state()).voiceName).toBe(system); // a falha não troca a voz

    const seen = await recordTexts(page);
    await select.selectOption('neural:pf_dora'); // o offscreen segue no pedido preso: o servidor não recebe outro
    await expect.poll(async () => (await state()).download).toBe('downloading');
    const reading = await state();
    expect(reading).toMatchObject({ playing: true, paused: false, notice: 'downloadFailed' });
    expect(reading.i).toBeLessThan(reading.n);
    await finish({ type: 'downloaded' });

    await expect.poll(async () => (await seen()).pill).toContain(READY);
    expect((await seen()).announced).toContain(READY);
    expect((await state()).voiceName).toBe('neural:pf_dora');
  });
});

test('o background registra os modelos que as abas mandam, sem perder nenhum, e recusa id desconhecido', async () => {
  const page = await ctx.newPage();
  await page.goto(new URL('options.html', sw.url()).href); // uma página da extensão, para mandar como o Leitor
  try {
    await page.evaluate(() => Promise.all(
      ['outro', 'kitten', 'kokoro', 'kitten'].map((model) => chrome.runtime.sendMessage({ type: 'model-downloaded', model })),
    ));
    await expect.poll(() => sw.evaluate(() => chrome.storage.local.get(['neuralModel', 'neuralModels'])))
      .toEqual({ neuralModel: 'ready', neuralModels: ['kitten', 'kokoro'] });
  } finally {
    await removeModels();
  }
  await page.close();
});

// O Safari não tem voz do sistema. Aqui o Chromium responde uma lista vazia, com a chave do OpenRouter salva.
test('sem voz do sistema: as online na lista não bastam, e o trecho pedido espera por uma voz', async () => {
  type G = { realVoices: typeof chrome.tts.getVoices };
  await sw.evaluate(async () => {
    (globalThis as unknown as G).realVoices = chrome.tts.getVoices;
    chrome.tts.getVoices = (async () => []) as unknown as typeof chrome.tts.getVoices;
    await chrome.storage.local.set({ openrouterKey: 'sk-or-teste' });
  });
  try {
    const { page, state } = await openAndToggle('artigo.html', {
      msg: { type: 'read-selection', mode: 'only' },
      beforeRun: (p) => p.getByText('Quando a noite chegou').selectText(),
    });
    expect(await state()).toMatchObject({ error: 'noVoices', playing: false, voiceName: '' });
    await expect(page.locator('#fala-ai-host #fala-voz option:checked')).toHaveText('Sem vozes');

    await sw.evaluate(() => void (chrome.tts.getVoices = (globalThis as unknown as G).realVoices));
    const host = page.locator('#fala-ai-host');
    await host.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect.poll(async () => (await state()).playing).toBe(true);
    expect(await state()).toMatchObject({ error: null, n: 1 }); // só a seleção, não a página
    await close(page);
    await page.close();
  } finally {
    await sw.evaluate(async () => {
      chrome.tts.getVoices = (globalThis as unknown as G).realVoices;
      await chrome.storage.local.remove('openrouterKey');
    });
  }
});
