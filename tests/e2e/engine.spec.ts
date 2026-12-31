import { expect, test, type Frame, type Page } from '@playwright/test';
import { createReadStream, existsSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Transform } from 'node:stream';
import { launch, type Harness } from './harness';

// O motor neural (Kokoro e Kitten): no iframe dentro de uma página comum (Zigzag) e, no leitor, no offscreen document (Chrome). O
// Hugging Face é redirecionado para os arquivos locais (fora do git, em bench/models/kokoro-web/ e kitten-mini/); sem eles, o teste aparece como pulado. É um
// redirecionamento, não route.fulfill: com o corpo de 92 MB numa mensagem do DevTools, o navegador caía. O offscreen
// não passa pelo route do Playwright: no e2e, ele recebe o servidor local como base (`e2eHf`) e pede direto a ele.
const KOKORO_DIR = path.resolve('bench/models/kokoro-web');
const KITTEN_DIR = path.resolve('bench/models/kitten-mini');
/** Caminho no Hugging Face → arquivo local. */
const KOKORO_FILES: Record<string, string> = {
  'model_dq8.onnx': path.join(KOKORO_DIR, 'model_dq8.onnx'),
  ...Object.fromEntries(['pf_dora', 'pm_alex', 'ef_dora', 'am_michael', 'af_heart'].map((v) => [`voices/${v}.bin`, path.join(KOKORO_DIR, `${v}.bin`)])),
};
const KITTEN_FILES: Record<string, string> = {
  'kitten_tts_2_mini_int4.onnx': path.join(KITTEN_DIR, 'kitten_tts_2_mini_int4.onnx'),
  'voices_pt.npz': path.join(KITTEN_DIR, 'voices_pt.npz'),
  'voices_en.npz': path.join(KITTEN_DIR, 'voices_en.npz'),
};
const FILES: Record<string, string> = { ...KOKORO_FILES, ...KITTEN_FILES };
const present = Object.values(FILES).every((f) => existsSync(f));

interface Result {
  samples: number;
  at: number[];
  charIndex: number[];
}

test.describe('motor neural', () => {
  test.skip(!present, 'modelos ausentes em bench/models/kokoro-web/ ou kitten-mini/');

  let h: Harness;
  let models: http.Server;
  let modelsBase: string;
  const remote: string[] = [];
  /** Com o cache vazio, faz o download falhar (HTTP 500), como um Hugging Face fora do ar. */
  let failHf = false;
  const hf: string[] = [];
  /** Caminhos pedidos ao servidor local direto pelo offscreen (sem passar pelo redirecionamento do Hugging Face). */
  const served: string[] = [];

  test.beforeAll(async () => {
    models = http.createServer((req, res) => {
      const direct = Object.entries(FILES).find(([p]) => req.url === `/${p}`);
      if (direct) {
        served.push(direct[0]);
        if (failHf) return void res.writeHead(500).end();
      }
      const file = direct?.[1] ?? Object.values(FILES).find((f) => req.url === `/${path.basename(f)}`);
      if (!file) return void res.writeHead(404).end();
      res.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' });
      // ~40 MB/s: o download do modelo leva uns 2 s, o bastante para ver o progresso sem atrasar os testes.
      const slow = new Transform({ transform: (chunk, _enc, done) => void setTimeout(() => done(null, chunk), 25) });
      createReadStream(file, { highWaterMark: 1 << 20 }).pipe(slow).pipe(res);
    });
    await new Promise<void>((r) => models.listen(0, '127.0.0.1', r));
    modelsBase = `http://127.0.0.1:${(models.address() as AddressInfo).port}/`;

    h = await launch('pt-BR');
    await h.sw.evaluate((b) => chrome.storage.local.set({ e2eHf: b }), modelsBase);
    await h.ctx.route('https://huggingface.co/**', (route) => {
      if (failHf) return route.fulfill({ status: 500 });
      const file = Object.entries(FILES).find(([p]) => route.request().url().endsWith(p))?.[1];
      return file ? route.fulfill({ status: 302, headers: { location: modelsBase + path.basename(file) } }) : route.abort();
    });
    h.ctx.on('request', (r) => {
      const u = r.url();
      if (u.startsWith('https://huggingface.co/')) hf.push(u);
      else if (!/^(chrome-extension|data|blob):/.test(u) && !u.startsWith(h.base) && !u.startsWith(modelsBase)) remote.push(u);
    });
  });

  test.afterAll(async () => {
    await h?.close();
    models?.close();
  });

  async function engineIn(page: Page): Promise<Frame> {
    const id = new URL(h.sw.url()).host;
    await page.goto(`${h.base}artigo.html`);
    await page.evaluate((src) => {
      const f = document.createElement('iframe');
      f.src = src;
      f.style.cssText = 'position:fixed;width:0;height:0;border:0';
      document.body.append(f);
    }, `chrome-extension://${id}/engine.html`);
    const frame = () => page.frames().find((f) => f.url().endsWith('/engine.html'));
    await expect.poll(async () => (await frame()?.evaluate(() => 'falaEngine' in globalThis)) ?? false).toBe(true);
    return frame()!;
  }

  const synth = (frame: Frame, text: string) =>
    frame.evaluate(async (t) => {
      const engine = (globalThis as unknown as {
        falaEngine: { synth(...a: unknown[]): Promise<{ audio: Float32Array; events: { at: number; event: { charIndex: number } }[] }[]> };
      }).falaEngine;
      const chunks = await engine.synth(t, 'pt-BR', 'pf_dora', 1);
      return chunks.map((c) => ({ samples: c.audio.length, at: c.events.map((e) => e.at), charIndex: c.events.map((e) => e.event.charIndex) }));
    }, text);

  test('sintetiza no iframe da página, com o normalizador e sem CDN', async () => {
    const page = await h.ctx.newPage();
    const frame = await engineIn(page);
    const chunks: Result[] = await synth(frame, 'Lá fora, a chuva caía às 21h30.');
    // O iframe não é isolado (sem threads): sem GPU, vários workers dividem a frase cortada na vírgula (fase 12); com
    // GPU, ela vai inteira (fase 13).
    const gpu = await frame.evaluate(() =>
      (globalThis as unknown as { falaEngine: { trace: string[] } }).falaEngine.trace.some((l) => l.endsWith(' pool kokoro: webgpu')));
    expect(chunks).toHaveLength(gpu ? 1 : 2);
    expect(chunks.flatMap((c) => c.charIndex)).toEqual([0, 3, 9, 11, 17, 22, 25]); // posições na frase inteira
    expect(chunks.reduce((n, c) => n + c.samples, 0)).toBeGreaterThan(24000); // mais de 1 s de fala ("vinte e uma horas e trinta" incluído)
    for (const c of chunks) {
      expect(c.samples % 600).toBe(0);
      c.at.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(c.at[i]!)); // os tempos são relativos ao bloco
      expect(c.at.at(-1)!).toBeLessThan(c.samples / 24000);
    }
    expect(hf.length).toBeGreaterThan(0);
    expect(remote).toEqual([]);
    await page.close();
  });

  test('numa segunda página, o modelo e a voz vêm do cache', async () => {
    const before = hf.length;
    const page = await h.ctx.newPage();
    const frame = await engineIn(page);
    const [r] = await synth(frame, 'Ele demorou a responder.');
    expect(r!.charIndex).toEqual([0, 4, 12, 14]);
    expect(hf.length).toBe(before);
    expect(remote).toEqual([]);
    await page.close();
  });

  test('o Kitten int8 de antes da fase 8 sai do cache quando o Kitten abre', async () => {
    const OLD = 'https://huggingface.co/KittenML/kitten-tts-2-mini/resolve/8e89ae2a718ee4bb893c67d67657e520e6112faf/kitten_tts_2_mini.onnx';
    const page = await h.ctx.newPage();
    const frame = await engineIn(page);
    const keys = () => frame.evaluate(async () => (await (await caches.open('kitten-mini-v1')).keys()).map((r) => r.url.split('/').at(-1)));
    await frame.evaluate(async (u) => (await caches.open('kitten-mini-v1')).put(u, new Response('int8')), OLD);
    expect(await keys()).toContain('kitten_tts_2_mini.onnx');
    const n = await frame.evaluate(async () => {
      const engine = (globalThis as unknown as { falaEngine: { synth(...a: unknown[]): Promise<unknown[]> } }).falaEngine;
      return (await engine.synth('Ele demorou a responder.', 'pt-BR', 'kt_beatriz', 1)).length;
    });
    expect(n).toBe(1);
    // A voz em inglês: o .npz dela e a voz en-US do espeak, que vão no pacote da extensão.
    const en = await frame.evaluate(async () => {
      const engine = (globalThis as unknown as { falaEngine: { synth(...a: unknown[]): Promise<{ events: unknown[] }[]> } }).falaEngine;
      return (await engine.synth('He took a while to answer.', 'en-US', 'kt_grace', 1))[0]!.events.length;
    });
    expect(en).toBe(6);
    await expect.poll(keys).toEqual(expect.arrayContaining(['kitten_tts_2_mini_int4.onnx', 'voices_pt.npz', 'voices_en.npz']));
    await expect.poll(keys).not.toContain('kitten_tts_2_mini.onnx');
    await page.close();
  });

  test('Ajustes: baixa a voz natural (o Kitten, padrão em pt-BR) com progresso e a leitura troca para ela na frase seguinte', async () => {
    // Do zero: sem o modelo no cache e sem a voz natural instalada.
    await h.sw.evaluate(async () => {
      await caches.delete('kokoro-v1');
      await caches.delete('kitten-mini-v1');
      await chrome.storage.local.remove(['neuralModel', 'neuralModels', 'voice:pt', 'voice:es', 'voice:en']);
    });
    const before = served.length;
    const page = await h.ctx.newPage();
    const url = `${h.base}artigo.html`;
    await page.goto(url);
    await h.runInTab(url, { type: 'toggle' });
    const host = page.locator('#fala-ai-host');
    const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as {
      i: number; wordEvents: number; error: string | null; voiceName: string; loading: boolean; download: string;
    };
    await expect.poll(async () => (await state()).loading, { timeout: 10_000 }).toBe(false);
    expect(await state()).toMatchObject({ download: 'offer', voiceName: expect.not.stringMatching(/^neural:/) });
    await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0); // voz do sistema

    // Pausada, a troca é previsível: depois da retomada, a frase atual termina na voz do sistema e a seguinte é natural.
    await host.getByRole('button', { name: 'Pausar' }).click();
    const gear = host.getByRole('button', { name: 'Ajustes' });
    await gear.click();
    const dialog = host.getByRole('dialog', { name: 'Ajustes' });
    // Um botão por modelo, o padrão do idioma da página (pt-BR: Kitten) primeiro.
    await expect(dialog.locator('.natural span')).toHaveText('Baixe uma voz natural, uma vez só:');
    await expect(dialog.locator('.natural button')).toHaveText(['Recomendada · 60 MB', 'Português, espanhol e inglês · 86 MB']);
    await dialog.getByRole('button', { name: 'Baixar a voz natural recomendada, 60 MB (Português e inglês)' }).click();
    await expect(dialog.locator('.natural span')).toHaveText(/^Baixando a voz natural… \d+%$/);
    await expect(host.locator('.status')).toHaveText(/^Voz natural: \d+%$/);
    await expect(host.getByRole('combobox', { name: 'Voz' })).toBeFocused(); // o botão sumiu e o foco não se perdeu

    await expect.poll(async () => (await state()).download, { timeout: 60_000 }).toBe('ready');
    await expect(host.getByRole('status')).toHaveText('Voz natural pronta');
    await expect(host.locator('.status')).toHaveText('Voz natural pronta'); // o fecho também à vista, na pílula
    // O outro modelo continua oferecido.
    await expect(dialog.locator('.natural button')).toHaveText(['Português, espanhol e inglês · 86 MB']);
    expect(await h.sw.evaluate(() => chrome.storage.local.get(['neuralModel', 'neuralModels', 'voice:pt', 'voice:es', 'voice:en']))).toEqual({
      neuralModel: 'ready', neuralModels: ['kitten'], 'voice:pt': 'neural:kt_beatriz', 'voice:en': 'neural:kt_grace',
    });
    expect((await state()).voiceName).toBe('neural:kt_beatriz');
    const select = host.getByRole('combobox', { name: 'Voz' });
    await expect(select.locator('option:checked')).toHaveText('Beatriz (Natural, Brasil)');
    expect(await select.locator('option').allTextContents()).toEqual(
      expect.arrayContaining(['Beatriz (Natural, Brasil)', 'Thiago (Natural, Brasil)', 'Dora (Natural, Brasil)', 'Alex (Natural, Brasil)']),
    );
    // Só o modelo da voz padrão veio do Hugging Face (o servidor local, no e2e), cada arquivo uma vez; o do Kokoro fica
    // para quando se usar uma voz dele.
    for (const file of Object.keys(KITTEN_FILES)) expect(served.slice(before).filter((p) => p === file), file).toHaveLength(1);
    for (const file of Object.keys(KOKORO_FILES)) expect(served.slice(before).filter((p) => p === file), file).toHaveLength(0);

    await gear.click();
    await host.getByRole('button', { name: 'Reproduzir' }).click();
    await expect.poll(async () => (await engineTrace()).some((l) => / word$/.test(l)), { timeout: 30_000 }).toBe(true);
    expect(page.frames().some((f) => f.url().endsWith('/engine.html'))).toBe(false); // no Chrome, o motor é o offscreen
    // Com GPU, o Kitten vai ao WebGPU (fase 13). Sem ela, o offscreen cross-origin isolated (COOP/COEP no manifesto)
    // tem 1 worker com threads no WASM (fase 9).
    expect(await engineTrace()).toEqual(expect.arrayContaining([expect.stringMatching(/ pool kitten: (webgpu|1 worker\(s\) × [2-4] thread\(s\))$/)]));
    expect((await state()).error).toBeNull();
    expect(remote).toEqual([]);
    await page.close();
  });

  test('o leitor lê com o Kitten: palavra a palavra, até o fim', async () => {
    test.setTimeout(180_000);
    const before = served.length;
    const { page, state, diagnose } = await readNeural(true, 'neural:kt_beatriz');
    await expect.poll(async () => (await state()).i, { timeout: 90_000 }).toBeGreaterThanOrEqual(1).catch(diagnose);
    await expect.poll(async () => (await state()).playing, { timeout: 150_000 }).toBe(false).catch(diagnose);
    expect(await state()).toMatchObject({ i: 5, error: null, stalls: 0 });
    expect((await state()).wordEvents).toBeGreaterThan(10);
    expect(served.length).toBe(before); // modelo e vozes vieram do cache
    expect(remote).toEqual([]);
    await page.close();
  });

  test('escolher uma voz do outro modelo baixa com progresso e troca para ela no fim', async () => {
    const before = served.length;
    await h.sw.evaluate(() => chrome.storage.local.set({ neuralModel: 'ready', neuralModels: ['kitten'], 'voice:pt': 'neural:kt_beatriz' }));
    const page = await h.ctx.newPage();
    const url = `${h.base}artigo.html`;
    await page.goto(url);
    await h.runInTab(url, { type: 'toggle' });
    const host = page.locator('#fala-ai-host');
    const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as { voiceName: string; loading: boolean; download: string; error: string | null };
    const logs: string[] = [];
    page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
    const diagnose = async (e: Error): Promise<never> => {
      throw new Error([e.message, `estado: ${JSON.stringify(await state())}`, `servidos: ${served.slice(before).join(', ')}`,
        'offscreen:', ...(await engineTrace()).slice(-40), 'console:', ...logs].join('\n'));
    };
    await expect.poll(async () => (await state()).loading, { timeout: 10_000 }).toBe(false);
    expect(await state()).toMatchObject({ voiceName: 'neural:kt_beatriz', download: 'ready' });
    await host.getByRole('button', { name: 'Pausar' }).click();
    await host.getByRole('button', { name: 'Ajustes' }).click();
    await host.getByRole('combobox', { name: 'Voz' }).selectOption('neural:pf_dora');
    await expect(host.getByRole('dialog', { name: 'Ajustes' }).locator('.natural span')).toHaveText(/^Baixando a voz natural… \d+%$/);
    expect((await state()).voiceName).toBe('neural:kt_beatriz'); // até acabar, a voz atual segue
    await expect.poll(async () => (await state()).voiceName, { timeout: 60_000 }).toBe('neural:pf_dora').catch(diagnose);
    expect(await state()).toMatchObject({ download: 'ready', error: null });
    await expect(host.getByRole('dialog', { name: 'Ajustes' }).locator('.natural')).toBeHidden(); // não resta modelo a baixar
    expect(await h.sw.evaluate(() => chrome.storage.local.get(['neuralModels', 'voice:pt']))).toEqual({ neuralModels: ['kitten', 'kokoro'], 'voice:pt': 'neural:pf_dora' });
    for (const file of ['model_dq8.onnx', 'voices/pf_dora.bin']) expect(served.slice(before).filter((p) => p === file), file).toHaveLength(1);
    await page.close();
  });

  test('o leitor lê com a voz neural: palavras, pausa, retomada e pulo', async () => {
    const before = served.length;
    const { page, host, state, diagnose } = await readNeural(true);
    // O primeiro áudio espera o modelo (já em cache do teste anterior) e a sessão dos workers.
    await expect.poll(async () => (await state()).wordEvents, { timeout: 60_000 }).toBeGreaterThan(2).catch(diagnose);
    expect(await state()).toMatchObject({ playing: true, paused: false, error: null, stalls: 0 });

    // Pausa: os eventos de palavra param junto com o relógio de áudio.
    await host.getByRole('button', { name: 'Pausar' }).click();
    expect((await state()).paused).toBe(true);
    await page.waitForTimeout(300); // eventos já em voo
    const frozen = (await state()).wordEvents;
    await page.waitForTimeout(1500);
    expect((await state()).wordEvents).toBe(frozen);
    await host.getByRole('button', { name: 'Reproduzir' }).click();
    await expect.poll(async () => (await state()).wordEvents, { timeout: 15_000 }).toBeGreaterThan(frozen);

    // Passa de uma frase para a seguinte sozinho, com a seguinte já sintetizada.
    await expect.poll(async () => (await state()).i, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);

    // Pulo (⌥-clique): para a frase atual e lê a clicada (a última), que o motor neural sintetiza do zero.
    await page.getByText('Quando a noite chegou').click({ modifiers: ['Alt'] });
    await expect.poll(async () => (await state()).i, { timeout: 15_000 }).toBe(4);
    const atJump = (await state()).wordEvents;
    await expect.poll(async () => (await state()).wordEvents, { timeout: 30_000 }).toBeGreaterThan(atJump);

    // Chega ao fim sem travar e sem pedir nada fora do Hugging Face.
    await expect.poll(async () => (await state()).playing, { timeout: 60_000 }).toBe(false);
    expect(await state()).toMatchObject({ i: 5, error: null, stalls: 0 });
    expect(served.length).toBe(before); // modelo e voz vieram do cache
    expect(remote).toEqual([]);
    await page.close();
  });

  // No Chrome de verdade, o iframe só tocava depois de um clique (AUTOPLAY_BLOCKED); o offscreen toca sem gesto. O
  // Chromium do Playwright não reproduz esse bloqueio, então este teste só garante o caminho sem clique.
  test('sem clique na página (ícone ou atalho), o offscreen toca', async () => {
    const { page, state, diagnose } = await readNeural(false);
    await expect.poll(async () => (await state()).wordEvents, { timeout: 60_000 }).toBeGreaterThan(2).catch(diagnose);
    expect((await state()).error).toBeNull();
    await page.close();
  });

  // O Zigzag 1.0.0 não lista o offscreen aberto no getContexts, e criar outro falha: a leitura segue no que já existe.
  test('com o offscreen aberto mas fora do getContexts, a voz natural continua', async () => {
    await h.sw.evaluate(() => {
      const g = globalThis as unknown as { realContexts: unknown };
      g.realContexts = chrome.runtime.getContexts;
      chrome.runtime.getContexts = (async () => []) as unknown as typeof chrome.runtime.getContexts;
    });
    try {
      const { page, host, state, diagnose } = await readNeural(false);
      await expect.poll(async () => (await state()).wordEvents, { timeout: 60_000 }).toBeGreaterThan(2).catch(diagnose);
      await expect(host.getByText(/voz natural falhou/i)).toHaveCount(0);
      expect((await state()).voiceName).toMatch(/^neural:/);
      await page.close();
    } finally {
      await h.sw.evaluate(() => {
        chrome.runtime.getContexts = (globalThis as unknown as { realContexts: typeof chrome.runtime.getContexts }).realContexts;
      });
    }
  });

  // Com AUDIO_PLAYBACK como único motivo, o Chrome fecha o offscreen depois de 30 s sem som, o que cortaria um
  // download lento. Com WORKERS junto, ele deve continuar aberto.
  test('o offscreen continua aberto depois de 35 s sem som', async () => {
    test.setTimeout(60_000);
    const count = () => h.sw.evaluate(async () =>
      (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] })).length);
    expect(await count()).toBe(1);
    await new Promise((r) => setTimeout(r, 35_000));
    expect(await count()).toBe(1);
  });

  // Por último: deixa o cache sem o modelo.
  test('voz natural que falha: a frase recomeça na voz do sistema e o cartão avisa até ser dispensado', async () => {
    // O offscreen guarda o modelo e a voz na memória: fechado, o próximo abre do zero e precisa do cache vazio.
    await h.sw.evaluate(async () => {
      await chrome.offscreen.closeDocument().catch(() => {});
      await caches.delete('kokoro-v1');
      await caches.delete('kitten-mini-v1');
    });
    failHf = true;
    try {
      const { page, host, state, diagnose } = await readNeural(false);
      let at = await state();
      await expect.poll(async () => (at = await state()).voiceName, { timeout: 30_000 }).not.toMatch(/^neural:/).catch(diagnose);
      // A mesma frase (a primeira), na segunda fala: a da voz natural falhou e esta é a do sistema.
      expect(at).toMatchObject({ i: 0, uttId: 2, error: null, stalls: 0 });
      const card = host.locator('.message p');
      await expect(card).toHaveText(/^A voz natural falhou\. A leitura seguiu com .+\.$/);
      await expect(host.getByRole('status')).toHaveText(/^A voz natural falhou\./);
      await expect.poll(async () => (await state()).wordEvents, { timeout: 20_000 }).toBeGreaterThan(0);
      await expect.poll(async () => (await state()).i, { timeout: 20_000 }).toBeGreaterThan(0);
      await expect(card).toHaveText(/^A voz natural falhou/); // o aviso não some quando a fala recomeça
      expect(page.frames().some((f) => f.url().endsWith('/engine.html'))).toBe(false); // nenhum iframe na página
      // Só nesta aba: a preferência continua a natural.
      expect(await h.sw.evaluate(() => chrome.storage.local.get('voice:pt'))).toEqual({ 'voice:pt': 'neural:pf_dora' });

      await host.getByRole('button', { name: 'Entendi' }).click();
      await expect(host.locator('.message')).toBeHidden();
      expect((await state()).playing).toBe(true);
      await page.close();
    } finally {
      failHf = false;
    }
  });

  // Chrome fecha (ou derruba) o offscreen no meio do download: nenhuma mensagem do motor chega mais. Sem o prazo de
  // DOWNLOAD_STALL_MS, o download ficava em 'downloading' até recarregar a página, sem como tentar de novo.
  test('offscreen fechado no meio do download: o download falha no prazo e "Tentar de novo" baixa', async () => {
    test.setTimeout(120_000);
    await h.sw.evaluate(async () => {
      await chrome.offscreen.closeDocument().catch(() => {});
      await caches.delete('kokoro-v1');
      await caches.delete('kitten-mini-v1');
      await chrome.storage.local.remove(['neuralModel', 'neuralModels', 'voice:pt', 'voice:es', 'voice:en']);
    });
    const page = await h.ctx.newPage();
    const url = `${h.base}artigo.html`;
    await page.goto(url);
    await h.runInTab(url, { type: 'toggle' });
    const host = page.locator('#fala-ai-host');
    const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as { loading: boolean; download: string };
    await expect.poll(async () => (await state()).loading, { timeout: 10_000 }).toBe(false);
    await host.getByRole('button', { name: 'Pausar' }).click();
    await host.getByRole('button', { name: 'Ajustes' }).click();
    const dialog = host.getByRole('dialog', { name: 'Ajustes' });
    await dialog.getByRole('button', { name: 'Baixar a voz natural recomendada, 60 MB (Português e inglês)' }).click();
    await expect(dialog.locator('.natural span')).toHaveText(/^Baixando a voz natural… [1-9]\d*%$/);
    await h.sw.evaluate(() => chrome.offscreen.closeDocument());

    const t0 = Date.now();
    await expect.poll(async () => (await state()).download, { timeout: 45_000, intervals: [1_000] }).toBe('failed');
    expect(Date.now() - t0).toBeGreaterThan(20_000); // falhou pelo prazo, não por outro motivo
    await page.keyboard.press('Escape');
    await expect(host.locator('.message p')).toHaveText('Não deu para baixar a voz natural.');
    await host.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect.poll(async () => (await state()).download, { timeout: 60_000 }).toBe('ready');
    await page.close();
  });

  // GH-3: o getContexts já lista o offscreen antes de ele ouvir; o pedido da outra aba tem de esperar a abertura.
  test('com o offscreen fechado, dois downloads pedidos quase juntos em abas diferentes terminam', async () => {
    test.setTimeout(120_000);
    await h.sw.evaluate(async () => {
      await chrome.offscreen.closeDocument().catch(() => {});
      await caches.delete('kokoro-v1');
      await caches.delete('kitten-mini-v1');
      await chrome.storage.local.remove(['neuralModel', 'neuralModels', 'voice:pt', 'voice:es', 'voice:en']);
    });
    /** Os avisos de download que falhou, em qualquer das abas. */
    const failures: string[] = [];
    const tabs = [];
    // Um modelo em cada aba: com o mesmo nas duas, o registro de uma faria a outra, que falhou, parecer pronta.
    for (const [hash, name] of [['#a', /60 MB/], ['#b', /86 MB/]] as const) {
      const page = await h.ctx.newPage();
      page.on('console', (m) => { if (m.text().includes('download da voz natural')) failures.push(m.text()); });
      const url = `${h.base}artigo.html${hash}`;
      await page.goto(url);
      await h.runInTab(url, { type: 'toggle' });
      const host = page.locator('#fala-ai-host');
      const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as { loading: boolean; download: string };
      await expect.poll(async () => (await state()).loading, { timeout: 10_000 }).toBe(false);
      await host.getByRole('button', { name: 'Pausar' }).click();
      await host.getByRole('button', { name: 'Ajustes' }).click();
      tabs.push({ page, state, button: host.getByRole('dialog', { name: 'Ajustes' }).getByRole('button', { name }) });
    }
    const stored = () => h.sw.evaluate(async () => ((await chrome.storage.local.get('neuralModels')).neuralModels ?? []) as string[]);

    // A segunda aba pede assim que o getContexts lista o documento, ainda carregando: é onde o pedido se perdia.
    const listed = h.sw.evaluate(async () => {
      while (!(await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] })).length) {
        await new Promise((r) => setTimeout(r, 1));
      }
    });
    await tabs[0]!.button.dispatchEvent('click'); // sem as esperas do click(), que passariam da janela
    await listed;
    await tabs[1]!.button.dispatchEvent('click');

    // Cada download termina registrado ou avisando a falha.
    await expect.poll(async () => (await stored()).length + failures.length, { timeout: 60_000 }).toBe(2);
    expect(failures).toEqual([]);
    expect((await stored()).sort()).toEqual(['kitten', 'kokoro']);
    for (const { page, state } of tabs) {
      await expect.poll(async () => (await state()).download).toBe('ready');
      await page.close();
    }
  });

  /** Rastro do motor no offscreen (`falaEngine.trace`), pedido pelo background. */
  const engineTrace = () =>
    h.sw.evaluate(() => (globalThis as unknown as { falaTrace(): Promise<string[]> }).falaTrace()).then((t) => t ?? []);

  /** Abre o artigo e lê com a voz neural. `gesture`: clica na página antes, como quem já interagiu com ela. */
  async function readNeural(gesture: boolean, voice = 'neural:pf_dora') {
    await h.sw.evaluate((v) => chrome.storage.local.set({ neuralModel: 'ready', neuralModels: [v.startsWith('neural:kt_') ? 'kitten' : 'kokoro'], 'voice:pt': v }), voice);
    const page = await h.ctx.newPage();
    const logs: string[] = [];
    page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
    const url = `${h.base}artigo.html`;
    await page.goto(url);
    if (gesture) await page.getByRole('heading', { name: 'Uma tarde no parque' }).click();
    await h.runInTab(url, { type: 'toggle' });
    const host = page.locator('#fala-ai-host');
    const state = async () => JSON.parse((await host.getAttribute('data-state')) ?? '{}') as {
      i: number; n: number; uttId: number; playing: boolean; paused: boolean; wordEvents: number; stalls: number;
      error: string | null; voiceName: string; loading: boolean;
    };
    await expect.poll(async () => (await state()).loading, { timeout: 10_000 }).toBe(false);
    expect((await state()).voiceName).toBe(voice);
    /** Junta ao erro o estado do leitor, o rastro do offscreen e o console da página. */
    const diagnose = async (e: Error): Promise<never> => {
      const trace = await engineTrace();
      throw new Error([e.message, `estado: ${JSON.stringify(await state())}`, 'offscreen:', ...trace, 'console:', ...logs].join('\n'));
    };
    return { page, host, state, diagnose };
  }
});

// Um site qualquer pode embutir engine.html (recurso acessível a todas as páginas, como o iframe do Motor precisa). Ele
// não pode fazer o Motor ler com a chave do OpenRouter que a pessoa salvou: a chave só serve a leituras da extensão.
test.describe('chave do OpenRouter', () => {
  const KEY = 'sk-or-e2e-falsa';
  const VOICE = 'online:openrouter:microsoft/mai-voice-2.1#pt-BR-Luana:MAI-Voice-2.1';
  let h: Harness;
  /** O Authorization de cada pedido ao OpenRouter. */
  const auth: string[] = [];

  test.beforeAll(async () => {
    h = await launch('pt-BR');
    await h.sw.evaluate((k) => chrome.storage.local.set({ openrouterKey: k }), KEY);
    await h.ctx.route('https://openrouter.ai/**', (route) => {
      auth.push(route.request().headers()['authorization'] ?? '');
      return route.fulfill({ status: 401, body: '{"error":"e2e"}' });
    });
  });

  test.afterAll(async () => {
    await h?.close();
  });

  /** Embute o Motor numa página comum e pede uma frase com voz online; com `token`, faz o papel do Leitor. */
  async function speakInFrame(token?: string): Promise<unknown> {
    const page = await h.ctx.newPage();
    await page.goto(`${h.base}artigo.html`);
    const id = new URL(h.sw.url()).host;
    const reply = await page.evaluate(([src, voice, t]) => new Promise<unknown>((resolve) => {
      const f = document.createElement('iframe');
      f.src = src;
      addEventListener('message', (e) => {
        const m = e.data as { from?: string; type?: string; event?: { type: string } } | undefined;
        if (m?.from !== 'fala-engine') return;
        if (m.type === 'ready') {
          if (t) f.contentWindow!.postMessage({ to: 'fala-engine', type: 'token', token: t }, '*');
          f.contentWindow!.postMessage({
            to: 'fala-engine', type: 'speak', id: 1, text: 'Olá.', lang: 'pt-BR', voice, speed: 1, volume: 0, next: [],
          }, '*');
        } else if (m.type === 'event' && m.event?.type !== 'start') resolve(m.event);
      });
      document.body.append(f);
    }), [`chrome-extension://${id}/engine.html`, VOICE, token ?? ''] as const);
    await page.close();
    return reply;
  }

  test('um site que embute o Motor não gasta a chave', async () => {
    auth.length = 0;
    // O que um site faria: embute o Motor, espera o "ready" e pede uma frase com voz online, sem token.
    expect(await speakInFrame()).toMatchObject({ type: 'error' });
    expect(auth).toEqual([]);
    // Nem com um token inventado.
    expect(await speakInFrame('abc.def')).toMatchObject({ type: 'error' });
    expect(auth).toEqual([]);
  });

  test('o iframe com o token do Leitor usa a chave', async () => {
    auth.length = 0;
    const token = await h.sw.evaluate(() => (globalThis as unknown as { falaEngineToken(): Promise<string> }).falaEngineToken());
    expect(token).not.toBe('');
    // O OpenRouter falso recusa (401): a frase falha, mas o pedido saiu com a chave da pessoa.
    expect(await speakInFrame(token)).toMatchObject({ type: 'error' });
    expect(auth).toEqual([`Bearer ${KEY}`]);
  });
});
