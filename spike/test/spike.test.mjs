import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const EXT_SRC = new URL('../extension/', import.meta.url).pathname;
let ctx, sw, server, base;

before(async () => {
  // Automação não concede activeTab; a cópia de teste ganha host_permissions.
  const ext = await mkdtemp(path.join(tmpdir(), 'fala-ext-'));
  await cp(EXT_SRC, ext, { recursive: true });
  const manifest = JSON.parse(await readFile(path.join(ext, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['<all_urls>'];
  await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));

  const fixture = await readFile(new URL('./fixture.html', import.meta.url), 'utf8');
  server = http.createServer((_, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(fixture);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;

  ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: !process.env.HEADED,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(() => chrome.storage.local.set({ volume: 0 })); // não tocar áudio durante o teste
});

after(async () => {
  await ctx?.close();
  server?.close();
});

async function waitFor(fn, timeoutMs, label) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last.ok) return last.value;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`timeout: ${label} — último estado: ${JSON.stringify(last?.value)}`);
}

test('vozes disponíveis', async () => {
  const voices = await sw.evaluate(() => self.falaVoices());
  const pt = voices.filter((v) => v.lang?.toLowerCase().startsWith('pt'));
  console.log(`vozes: ${voices.length} total, ${pt.length} pt`);
  for (const v of pt) console.log(`  ${v.voiceName} (${v.lang}) eventos=[${v.eventTypes}] remote=${v.remote}`);
  assert.ok(voices.length > 0, 'nenhuma voz disponível para chrome.tts');
});

test('extrai só o artigo e lê até o fim com destaque de palavras (chrome.tts)', async () => {
  const final = await readFixture();
  assert.equal(final.engine, 'chrome-tts');
});

// Caminho usado no Zigzag, onde chrome.tts é só fachada. Aqui roda no Chromium, forçado por preferência.
test('lê até o fim com speechSynthesis', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ engine: 'webspeech' }));
  try {
    const final = await readFixture({ clickPlayIfBlocked: true });
    assert.equal(final.engine, 'webspeech');
  } finally {
    await sw.evaluate(() => chrome.storage.local.remove('engine'));
  }
});

async function readFixture({ clickPlayIfBlocked = false } = {}) {
  const page = await ctx.newPage();
  await page.goto(base);
  await sw.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    await self.falaToggle(tab.id);
  }, base);

  const hostEl = page.locator('#fala-ai-host');
  const text = await hostEl.getAttribute('data-text');
  for (const must of ['Uma tarde no parque', 'poesia brasileira', 'voltaram para casa']) {
    assert.ok(text.includes(must), `faltou "${must}"`);
  }
  for (const mustNot of ['Início', 'Portal de Teste', 'Publicidade', 'escondido', 'Rodapé']) {
    assert.ok(!text.includes(mustNot), `não devia conter "${mustNot}"`);
  }

  const diag = async () => JSON.parse(await hostEl.getAttribute('data-diag'));
  assert.equal((await diag()).n, 5, 'esperava 5 frases');

  if (clickPlayIfBlocked) {
    // Iniciar pelo ícone não conta como gesto na página; speechSynthesis pode recusar ('not-allowed').
    await page.waitForTimeout(1500);
    const d = await diag();
    console.log('após iniciar pelo ícone:', JSON.stringify({ playing: d.playing, lastError: d.lastError }));
    if (!d.playing) await hostEl.locator('button[title="Play/pause"]').click();
  }

  // Algum destaque de palavra deve aparecer durante a leitura.
  const sawWordHighlight = await waitFor(async () => {
    const d = await diag();
    return { ok: d.wordEvents > 0 || !d.playing, value: d };
  }, 30000, 'primeiro evento de palavra');

  const final = await waitFor(async () => {
    const d = await diag();
    return { ok: !d.playing, value: d };
  }, 90000, 'fim da leitura');
  console.log('diagnóstico final:', JSON.stringify(final));

  assert.equal(final.i, 5, 'não chegou ao fim');
  assert.equal(final.lastError, null);
  assert.equal(final.stalls, 0, 'watchdog precisou reiniciar frase');
  assert.ok(final.wordEvents > 0, `voz ${final.voiceName} não emitiu eventos de palavra (${JSON.stringify(sawWordHighlight)})`);
  assert.ok(final.latencyMs !== null && final.latencyMs < 300, `latência ${final.latencyMs} ms`);
  await page.close();
  return final;
}
