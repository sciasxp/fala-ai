// Fase 9, passo 2 no Chrome: o motor do Kitten int4 com o pool de verdade (workers × threads no WASM, e WebGPU),
// a antecipação de 3 frases do leitor e o relógio real. Mede a espera até a primeira fala (TTFA) e os engasgos.
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { createEspeakTie } from '../../lib/neural/espeak';
import { prepare, styleFor } from '../../lib/neural/kitten';
import kittenData from '../../lib/neural/kitten-espeak/data.data?url';
import kittenManifest from '../../lib/neural/kitten-espeak/manifest.json';
import { normalizePtBR } from '../../lib/neural/normalize';
import { readNpz } from '../../lib/neural/npz';
import { segmentSentences } from '../../lib/text';

const LOOKAHEAD = 3;
const SR = 24000;
const TEXTS = ['pt1', 'pt3', 'pt6'];
const $ = (id: string) => document.getElementById(id)!;
const log = (l: string) => void ($('log').textContent += `${l}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

interface Config { workers: number; threads: number; ep: 'wasm' | 'webgpu' }
interface Pool { run(ids: number[]): Promise<{ samples: number; ms: number }>; close(): void }

async function createPool(c: Config, model: Uint8Array, style: (n: number) => Float32Array): Promise<Pool> {
  const workers = await Promise.all(Array.from({ length: c.workers }, () => new Promise<Worker>((resolve, reject) => {
    const w = new Worker(new URL('./perf-worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => (data.type === 'ready' ? resolve(w) : reject(new Error(data.error)));
    w.postMessage({ type: 'init', model, threads: c.threads, ep: c.ep });
  })));
  const idle = [...workers];
  const waiting: ((w: Worker) => void)[] = [];
  const pending = new Map<number, { resolve(r: { samples: number; ms: number }): void; reject(e: Error): void }>();
  let next = 0;
  for (const w of workers) {
    w.onmessage = ({ data }) => {
      const p = pending.get(data.id)!;
      pending.delete(data.id);
      if (data.type === 'done') p.resolve(data);
      else p.reject(new Error(data.error));
      const q = waiting.shift();
      if (q) q(w);
      else idle.push(w);
    };
  }
  return {
    run: (ids) => new Promise((resolve, reject) => {
      const id = next++;
      const send = (w: Worker) => {
        pending.set(id, { resolve, reject });
        w.postMessage({ type: 'run', id, ids: BigInt64Array.from(ids, BigInt), style: style(ids.length) });
      };
      const w = idle.shift();
      if (w) send(w);
      else waiting.push(send);
    }),
    close: () => workers.forEach((w) => w.terminate()),
  };
}

/** Um texto lido como o motor lê: frase i toca quando pronta e a anterior acabou; ao começar, pede a i+3. */
async function read(pool: Pool, sentences: number[][][]) {
  const t0 = performance.now();
  const now = () => (performance.now() - t0) / 1000;
  const jobs: Promise<{ at: number; s: number; ms: number }>[] = [];
  const ask = (i: number) => {
    if (i < sentences.length && !jobs[i]) {
      jobs[i] = Promise.all(sentences[i]!.map((t) => pool.run(t))).then((r) => ({
        at: now(), s: r.reduce((n, x) => n + x.samples, 0) / SR, ms: r.reduce((n, x) => n + x.ms, 0),
      }));
    }
  };
  for (let i = 0; i <= LOOKAHEAD; i++) ask(i);
  let end = 0;
  let ttfa = 0;
  let stall = 0;
  let stalls = 0;
  let synthMs = 0;
  let audio = 0;
  for (let i = 0; i < sentences.length; i++) {
    const r = await jobs[i]!;
    const start = Math.max(r.at, end);
    if (i === 0) ttfa = start;
    else if (r.at > end + 0.01) {
      stall += r.at - end;
      stalls++;
    }
    await sleep((start - now()) * 1000);
    ask(i + LOOKAHEAD);
    end = start + r.s;
    synthMs += r.ms;
    audio += r.s;
  }
  return { ttfa, stall, stalls, rtf: synthMs / 1000 / audio };
}

const results: Record<string, unknown>[] = [];
const cores = navigator.hardwareConcurrency;
$('info').textContent = `núcleos: ${cores}; cross-origin isolated: ${self.crossOriginIsolated}; WebGPU: ${'gpu' in navigator}`;

$('rodar').onclick = async () => {
  ($('rodar') as HTMLButtonElement).disabled = true;
  try {
    const bytes = async (p: string) => new Uint8Array(await (await fetch(`/models/${p}`)).arrayBuffer());
    const espeak = await createEspeakTie(espeakWasm, { files: kittenManifest.files, data: new Uint8Array(await (await fetch(kittenData)).arrayBuffer()) }, 'pt-br');
    const pack = readNpz(await bytes('kitten-mini/voices_pt.npz'));
    const model = await bytes('kitten-mini/kitten_tts_2_mini_int4.onnx');
    const texts = ((await (await fetch('/texts.json')).json()) as { id: string; lang: string; text: string }[]).filter((t) => TEXTS.includes(t.id));
    const sentencesOf = (text: string) => segmentSentences(text, 'pt-BR').map((x) => prepare(text.slice(x.start, x.end), 'pt-BR', espeak, normalizePtBR).map((c) => c.tokens));
    const configs: Config[] = [
      { workers: 3, threads: 1, ep: 'wasm' }, // o motor de hoje
      { workers: 1, threads: 4, ep: 'wasm' },
      { workers: 2, threads: 2, ep: 'wasm' },
      { workers: 2, threads: 4, ep: 'wasm' },
      { workers: 3, threads: 2, ep: 'wasm' },
      { workers: 3, threads: 4, ep: 'wasm' },
      { workers: 1, threads: Math.max(1, cores - 2), ep: 'wasm' },
      { workers: 1, threads: 1, ep: 'webgpu' },
    ];
    for (const c of configs) {
      const name = c.ep === 'webgpu' ? 'WebGPU' : `${c.workers} workers × ${c.threads} threads`;
      log(`${name}…`);
      try {
        const pool = await createPool(c, model, (n) => styleFor(pack.beatriz!, n));
        await Promise.all(Array.from({ length: c.workers }, () => pool.run(sentencesOf(texts[0]!.text)[0]![0]!))); // aquecimento
        const rows = [];
        for (const t of texts) rows.push({ id: t.id, ...(await read(pool, sentencesOf(t.text))) });
        pool.close();
        results.push({ name, ...c, rows });
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${name}</td>${rows.map((r) => `<td>${r.ttfa.toFixed(2)} s${r.stalls ? ` <small>(${r.stalls} engasgo, ${r.stall.toFixed(1)} s)</small>` : ''}</td>`).join('')}<td>${(rows.reduce((n, r) => n + r.rtf, 0) / rows.length).toFixed(2)}</td>`;
        $('linhas').append(tr);
      } catch (e) {
        results.push({ name, ...c, error: String((e as Error)?.message ?? e) });
        log(`  ${name}: ERRO ${(e as Error)?.message ?? e}`);
      }
    }
    ($('copiar') as HTMLButtonElement).disabled = false;
    log('Pronto.');
  } catch (e) {
    log(`ERRO: ${(e as Error).stack ?? e}`);
  }
};

$('copiar').onclick = () => {
  const json = JSON.stringify({ ua: navigator.userAgent, cores, isolated: self.crossOriginIsolated, results });
  $('log').textContent = json;
  getSelection()?.selectAllChildren($('log'));
  void navigator.clipboard?.writeText(json).catch(() => {});
};
