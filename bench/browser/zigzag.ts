// Fase 13 no Zigzag: o motor do produto (modelos, pool e workers) com 3 workers WASM de 1 thread (o Zigzag de hoje)
// contra o WebGPU. Cada linha vai para o terminal do zigzag.mjs.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url';
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { createKitten } from '../../entrypoints/engine/models/kitten';
import { createKokoro } from '../../entrypoints/engine/models/kokoro';
import type { NaturalModel, SynthChunk } from '../../entrypoints/engine/models/model';
import { createWorkerPool } from '../../entrypoints/engine/worker-pool';
import { createEspeakTie } from '../../lib/neural/espeak';
import kittenData from '../../lib/neural/kitten-espeak/data.data?url';
import kittenManifest from '../../lib/neural/kitten-espeak/manifest.json';
import { castDoubleToFloat } from '../../lib/neural/onnx-cast';
import { segmentSentences } from '../../lib/text';

const log = async (line: string) => {
  document.getElementById('log')!.textContent += `${line}\n`;
  await fetch('/log', { method: 'POST', body: line }).catch(() => {});
};
const bytes = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};
const within = <T>(p: Promise<T>, s: number) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`passou de ${s} s`)), s * 1000))]);
const message = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 300);

let espeakReady: Promise<void> | null = null;
const ports = {
  kitten: {
    file: (p: string) => bytes(`/models/kitten-mini/${p}`),
    espeak: async (v: string) => createEspeakTie(espeakWasm, { files: kittenManifest.files, data: await bytes(kittenData) }, v),
  },
  kokoro: {
    file: (p: string) => bytes(`/models/kokoro-web/${p.replace('voices/', '')}`),
    espeak: async (v: string) => {
      espeakReady ??= initialize({ wasm: espeakWasm, manifest: espeakManifest, data: espeakData });
      await espeakReady;
      await setVoice(v);
      return getPhonemes;
    },
  },
};

type Sentence = { text: string; lang: string; voice: string };
const done = new Map<string, SynthChunk[][]>();

/** Uma configuração: abre o pool, aquece e sintetiza cada frase como o motor (cortada nas vírgulas, como no Zigzag). */
async function measure(name: string, model: 'kitten' | 'kokoro', file: string, gpu: boolean, sentences: Sentence[]) {
  const workers: Worker[] = [];
  try {
    let onnx: Uint8Array = await bytes(`/models/${file}`);
    if (gpu) onnx = castDoubleToFloat(onnx);
    let t0 = performance.now();
    const session = await within(createWorkerPool({
      spawn: () => {
        const w = gpu
          ? new Worker(new URL('../../entrypoints/engine/webgpu-worker.ts', import.meta.url), { type: 'module' })
          : new Worker(new URL('../../entrypoints/engine/worker.ts', import.meta.url), { type: 'module' });
        workers.push(w);
        return w;
      },
      size: gpu ? 1 : 3,
      threads: 1,
      model: onnx,
    }), 120);
    const open = (performance.now() - t0) / 1000;
    const use = async () => session;
    const natural: NaturalModel = model === 'kitten'
      ? createKitten({ ...ports.kitten, session: use }, { cut: true })
      : createKokoro({ ...ports.kokoro, session: use }, { cut: true });
    const synth = async (s: Sentence) => {
      const start = performance.now();
      const parts = await natural.parts(s.text, s.lang, s.voice, 1);
      let first = 0;
      void parts[0]?.then(() => (first = (performance.now() - start) / 1000), () => {});
      const chunks = await within(Promise.all(parts), 120);
      const total = (performance.now() - start) / 1000;
      const speech = chunks.reduce((n, c) => n + c.audio.length / c.sampleRate, 0);
      return { chunks, first, total, speech };
    };
    t0 = performance.now();
    await synth(sentences[0]!);
    await log(`[${name}] abertura ${open.toFixed(1)} s, 1ª frase a frio ${((performance.now() - t0) / 1000).toFixed(2)} s`);
    let total = 0;
    let speech = 0;
    const all: SynthChunk[][] = [];
    for (const [i, s] of sentences.entries()) {
      const r = await synth(s);
      total += r.total;
      speech += r.speech;
      all.push(r.chunks);
      await log(`[${name}] frase ${i + 1}: fala ${r.speech.toFixed(2)} s, ${r.chunks.length} trecho(s), 1º em ${r.first.toFixed(2)} s, toda em ${r.total.toFixed(2)} s`);
    }
    await log(`[${name}] RTF ${(total / speech).toFixed(3)} (${total.toFixed(1)} s para ${speech.toFixed(0)} s de fala)`);
    done.set(name, all);
  } catch (e) {
    await log(`[${name}] ERRO: ${message(e)}`);
  } finally {
    workers.forEach((w) => w.terminate());
  }
}

/** A saída de uma configuração contra a de outra do mesmo modelo: áudio válido, duração e correlação. */
async function compare(a: string, b: string) {
  const [x, y] = [done.get(a), done.get(b)];
  if (!x || !y) return;
  let xy = 0, xx = 0, yy = 0, bad = 0, length = 0;
  x.forEach((chunks, i) => chunks.forEach((c, k) => {
    const d = y[i]![k]!.audio;
    length = Math.max(length, Math.abs(c.audio.length - d.length) / c.sampleRate);
    for (const v of d) if (!Number.isFinite(v)) bad++;
    for (let j = 0; j < Math.min(c.audio.length, d.length); j++) {
      xy += c.audio[j]! * d[j]!; xx += c.audio[j]! ** 2; yy += d[j]! ** 2;
    }
  }));
  await log(`${b} contra ${a}: correlação ${(xy / Math.sqrt(xx * yy)).toFixed(4)}, rms ${Math.sqrt(yy / xx).toFixed(3)}×, amostras inválidas ${bad}, maior diferença de duração ${(length * 1000).toFixed(0)} ms`);
}

async function main() {
  type Gpu = { requestAdapter(): Promise<{ isFallbackAdapter?: boolean; info?: Record<string, unknown> } | null> };
  const gpu = (navigator as { gpu?: Gpu }).gpu;
  await log(`UA: ${navigator.userAgent}`);
  await log(`núcleos ${navigator.hardwareConcurrency}, isolada ${self.crossOriginIsolated}`);
  const adapter = await gpu?.requestAdapter().catch(() => null);
  await log(`WebGPU na página: ${!!gpu}, adaptador ${adapter ? JSON.stringify({ vendor: adapter.info?.vendor, arch: adapter.info?.architecture, reserva: adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter }) : 'nenhum'}`);
  const inWorker = await new Promise<string>((resolve) => {
    const w = new Worker(URL.createObjectURL(new Blob(['navigator.gpu ? navigator.gpu.requestAdapter().then((a) => postMessage(a ? "sim" : "sem adaptador"), (e) => postMessage(e.message)) : postMessage("não")'], { type: 'text/javascript' })));
    w.onmessage = (e) => resolve(e.data);
    w.onerror = (e) => resolve(e.message);
    setTimeout(() => resolve('sem resposta'), 10_000);
  });
  await log(`WebGPU no worker: ${inWorker}`);

  const texts = (await (await fetch('/texts.json')).json()) as { id: string; lang: string; text: string }[];
  const sentences = (ids: string[], voice: string, n: number) => texts.filter((t) => ids.includes(t.id)).flatMap((t) =>
    segmentSentences(t.text, t.lang).slice(0, n).map((x) => ({ text: t.text.slice(x.start, x.end), lang: t.lang, voice })));
  const kitten = sentences(['pt1', 'pt3', 'pt6'], 'kt_beatriz', 2);
  const pt = sentences(['pt1', 'pt3'], 'pf_dora', 2);
  const en = sentences(['en1', 'en5'], 'am_michael', 2);
  const kokoro = [...pt, ...en];
  const KITTEN = 'kitten-mini/kitten_tts_2_mini_int4.onnx';
  await measure('kitten wasm', 'kitten', KITTEN, false, kitten);
  await measure('kitten webgpu', 'kitten', KITTEN, true, kitten);
  await compare('kitten wasm', 'kitten webgpu');
  await measure('kokoro q8 wasm', 'kokoro', 'kokoro-web/model_quantized.onnx', false, kokoro);
  await measure('kokoro dq8 webgpu', 'kokoro', 'kokoro-web/model_dq8.onnx', true, kokoro);
  await measure('kokoro dq8 wasm', 'kokoro', 'kokoro-web/model_dq8.onnx', false, kokoro);
  await compare('kokoro dq8 wasm', 'kokoro dq8 webgpu');
  await measure('kokoro q8 webgpu', 'kokoro', 'kokoro-web/model_quantized.onnx', true, kokoro.slice(0, 2));
}

main().catch((e) => log(`ERRO: ${message(e)}`)).finally(() => log('FIM'));
