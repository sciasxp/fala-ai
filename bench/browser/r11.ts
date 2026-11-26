// Banca rodada 11, lado do navegador: o Kitten do produto (modelo, pool e workers do motor) no WASM com 4 threads (o
// Chrome de antes) e no WebGPU (fase 13). Quem chama é o r11.mjs.
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { createKitten } from '../../entrypoints/engine/models/kitten';
import { createWorkerPool } from '../../entrypoints/engine/worker-pool';
import { createEspeakTie } from '../../lib/neural/espeak';
import kittenData from '../../lib/neural/kitten-espeak/data.data?url';
import kittenManifest from '../../lib/neural/kitten-espeak/manifest.json';
import { castDoubleToFloat } from '../../lib/neural/onnx-cast';

const bytes = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());
const base64 = (a: Float32Array) => {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

async function gerar(engine: 'wasm' | 'webgpu', texts: { id: string; text: string }[], voices: string[]) {
  const model = await bytes('/models/kitten-mini/kitten_tts_2_mini_int4.onnx');
  const gpu = engine === 'webgpu';
  const session = await createWorkerPool({
    spawn: () => (gpu
      ? new Worker(new URL('../../entrypoints/engine/webgpu-worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('../../entrypoints/engine/worker.ts', import.meta.url), { type: 'module' })),
    size: 1,
    threads: gpu ? 1 : 4,
    model: gpu ? castDoubleToFloat(model) : model,
  });
  const kitten = createKitten({
    session: async () => session,
    file: (path) => bytes(`/models/kitten-mini/${path}`),
    espeak: async (voice) => createEspeakTie(espeakWasm, { files: kittenManifest.files, data: await bytes(kittenData) }, voice),
  });
  await kitten.synth(texts[0]!.text, 'pt-BR', voices[0]!, 1); // aquecimento
  const clips = [];
  for (const t of texts) {
    for (const voice of voices) {
      const t0 = performance.now();
      const chunks = await kitten.synth(t.text, 'pt-BR', voice, 1);
      const ms = performance.now() - t0;
      const audio = new Float32Array(chunks.reduce((n, c) => n + c.audio.length, 0));
      chunks.reduce((at, c) => (audio.set(c.audio, at), at + c.audio.length), 0);
      clips.push({ id: t.id, voice: voice.slice(3), ms, samples: audio.length, words: chunks.flatMap((c) => c.events.map((e) => e.at)), audio: base64(audio) });
    }
  }
  return clips;
}

Object.assign(globalThis, { gerar });
