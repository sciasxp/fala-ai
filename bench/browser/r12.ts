// Banca rodada 12, lado do navegador: o Kokoro do produto no Zigzag, o q8 em 3 workers WASM (hoje) contra o int8 só nos
// pesos no WebGPU (fase 13). Com vários workers, a frase é cortada nas vírgulas. Cada amostra vai em WAV para o r12.mjs.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url';
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { createKokoro } from '../../entrypoints/engine/models/kokoro';
import { createWorkerPool } from '../../entrypoints/engine/worker-pool';
import { castDoubleToFloat } from '../../lib/neural/onnx-cast';
import { segmentSentences } from '../../lib/text';

const CASES: [voices: string[], texts: string[]][] = [
  [['pf_dora', 'pm_alex'], ['pt1', 'pt5', 'pt6']],
  [['am_michael', 'af_heart'], ['en4', 'en5']],
  [['ef_dora'], ['es1', 'es3']],
];
const SR = 24000;

const log = async (line: string) => {
  document.getElementById('log')!.textContent += `${line}\n`;
  await fetch('/log', { method: 'POST', body: line });
};
const bytes = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

/** WAV float32 mono. */
function wav(samples: Float32Array): Blob {
  const h = new DataView(new ArrayBuffer(44));
  const tag = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  h.setUint32(4, 36 + samples.byteLength, true);
  tag(8, 'WAVEfmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 3, true); // IEEE float
  h.setUint16(22, 1, true);
  h.setUint32(24, SR, true);
  h.setUint32(28, SR * 4, true);
  h.setUint16(32, 4, true);
  h.setUint16(34, 32, true);
  tag(36, 'data');
  h.setUint32(40, samples.byteLength, true);
  return new Blob([h.buffer, samples as Float32Array<ArrayBuffer>]);
}

async function main() {
  await initialize({ wasm: espeakWasm, manifest: espeakManifest, data: espeakData });
  const texts = (await (await fetch('/texts.json')).json()) as { id: string; lang: string; text: string }[];
  for (const [engine, file, gpu] of [['q8', 'model_quantized.onnx', false], ['dq8', 'model_dq8.onnx', true]] as const) {
    const model: Uint8Array = await bytes(`/models/kokoro-web/${file}`);
    const workers: Worker[] = [];
    const session = await createWorkerPool({
      spawn: () => {
        const w = gpu
          ? new Worker(new URL('../../entrypoints/engine/webgpu-worker.ts', import.meta.url), { type: 'module' })
          : new Worker(new URL('../../entrypoints/engine/worker.ts', import.meta.url), { type: 'module' });
        workers.push(w);
        return w;
      },
      size: gpu ? 1 : 3,
      threads: 1,
      model: gpu ? castDoubleToFloat(model) : model,
    });
    const kokoro = createKokoro({
      session: async () => session,
      file: (p) => bytes(`/models/kokoro-web/${p.replace('voices/', '')}`),
      espeak: async (v) => (await setVoice(v), getPhonemes),
    });
    for (const [voices, ids] of CASES) {
      for (const id of ids) {
        const t = texts.find((x) => x.id === id)!;
        for (const voice of voices) {
          // Frase a frase, como o leitor pede.
          const parts: Float32Array[] = [];
          for (const x of segmentSentences(t.text, t.lang)) {
            for (const c of await kokoro.synth(t.text.slice(x.start, x.end), t.lang, voice, 1)) parts.push(c.audio);
          }
          const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
          parts.reduce((at, p) => (audio.set(p, at), at + p.length), 0);
          if (!audio.length || !audio.every(Number.isFinite)) throw new Error(`${engine} ${voice} ${id}: áudio inválido`);
          const name = `${engine}__${voice}__${id}.wav`;
          await fetch(`/wav?${name}`, { method: 'POST', body: wav(audio) });
          await log(`${name}: ${(audio.length / SR).toFixed(2)} s`);
        }
      }
    }
    workers.forEach((w) => w.terminate());
  }
}

main().catch((e) => log(`ERRO: ${(e as Error).message}`)).finally(() => log('FIM'));
