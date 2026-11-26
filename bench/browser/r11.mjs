// Banca rodada 11: Kitten int4 no WASM (4 threads) contra o WebGPU, textos pt de bench/texts.json, Beatriz e Rafael.
// Grava bench/out/r11/raw/<motor>__<voz>__<texto>.wav, imprime o RTF de cada motor e a maior diferença nos tempos das
// palavras. Roda da raiz: node bench/browser/r11.mjs   e, dentro de bench/: .venv/bin/python build_page.py r11
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const RAW = 'bench/out/r11/raw';
const SR = 24000;

/** WAV float32 mono. */
function wav(data) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(3, 20); // IEEE float
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(32, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const texts = JSON.parse(readFileSync('bench/texts.json', 'utf8')).filter((t) => t.lang === 'pt-BR');
rmSync(RAW, { recursive: true, force: true });
mkdirSync(RAW, { recursive: true });
const server = await createServer({ configFile: 'bench/browser/vite.config.ts' });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto(new URL('r11.html', server.resolvedUrls.local[0]).href);
  await page.waitForFunction(() => 'gerar' in globalThis);
  const words = {};
  for (const engine of ['wasm', 'webgpu']) {
    const clips = await page.evaluate(([e, t]) => globalThis.gerar(e, t, ['kt_beatriz', 'kt_rafael']), [engine, texts]);
    for (const c of clips) writeFileSync(`${RAW}/${engine}__${c.voice}__${c.id}.wav`, wav(Buffer.from(c.audio, 'base64')));
    words[engine] = clips;
    const ms = clips.reduce((n, c) => n + c.ms, 0);
    const s = clips.reduce((n, c) => n + c.samples, 0) / SR;
    console.log(`${engine}: ${(ms / 1000).toFixed(1)} s para ${s.toFixed(0)} s de áudio, RTF ${(ms / 1000 / s).toFixed(3)}`);
  }
  let worst = 0;
  let length = 0;
  words.wasm.forEach((a, i) => {
    const b = words.webgpu[i];
    if (a.words.length !== b.words.length) throw new Error(`${a.id} ${a.voice}: palavras ${a.words.length} contra ${b.words.length}`);
    a.words.forEach((at, k) => (worst = Math.max(worst, Math.abs(at - b.words[k]))));
    length = Math.max(length, Math.abs(a.samples - b.samples) / SR);
  });
  console.log(`maior diferença: palavra ${(worst * 1000).toFixed(0)} ms, duração do clipe ${(length * 1000).toFixed(0)} ms`);
} finally {
  await browser.close();
  await server.close();
}
