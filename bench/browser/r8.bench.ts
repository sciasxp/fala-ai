// Banca rodada 8: Kitten mini int8 (o do produto) contra o int4, pelo caminho do motor (normalizador pt-BR,
// onnxruntime-web WASM), nos textos pt de bench/texts.json, Beatriz e Rafael. Grava bench/out/r8/raw/<motor>__<voz>__<texto>.wav
// e imprime o tempo de síntese (RTF) de cada modelo; depois, dentro de bench/: .venv/bin/python build_page.py r8. Roda com:
// npx vitest run --config bench/browser/vitest.config.ts bench/browser/r8.bench.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import { it } from 'vitest';
import { createEspeakTie } from '../../lib/neural/espeak';
import { finishChunk, prepare, SAMPLE_RATE, styleFor, withGaps } from '../../lib/neural/kitten';
import { normalizePtBR } from '../../lib/neural/normalize';
import { readNpz } from '../../lib/neural/npz';

const RAW = 'bench/out/r8/raw';

/** WAV float32 mono. */
function wav(samples: Float32Array): Buffer {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(3, 20); // IEEE float
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SAMPLE_RATE, 24);
  h.writeUInt32LE(SAMPLE_RATE * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(32, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

it('Kitten int8 contra int4', async () => {
  mkdirSync(RAW, { recursive: true });
  ort.env.wasm.numThreads = 1;
  const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8'));
  const espeak = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data: new Uint8Array(readFileSync('lib/neural/kitten-espeak/data.data')) }, 'pt-br');
  const pack = readNpz(new Uint8Array(readFileSync('bench/models/kitten-mini/voices_pt.npz')));
  const texts = (JSON.parse(readFileSync('bench/texts.json', 'utf8')) as { id: string; lang: string; text: string }[]).filter((t) => t.lang === 'pt-BR');
  for (const [engine, file] of [['kitten8', 'kitten_tts_2_mini.onnx'], ['kitten4', 'kitten_tts_2_mini_int4.onnx']]) {
    const t0 = performance.now();
    const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(`bench/models/kitten-mini/${file}`)), { executionProviders: ['wasm'] });
    const load = performance.now() - t0;
    let synth = 0;
    let seconds = 0;
    for (const t of texts) {
      for (const voice of ['beatriz', 'rafael']) {
        const parts: Float32Array[] = [];
        for (const [i, c] of prepare(t.text, 'pt-BR', espeak, normalizePtBR).entries()) {
          const s0 = performance.now();
          const out = await session.run({
            input_ids: new ort.Tensor('int64', BigInt64Array.from(c.tokens, BigInt), [1, c.tokens.length]),
            style: new ort.Tensor('float32', styleFor(pack[voice]!, c.tokens.length), [1, 256]),
            speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
          });
          synth += performance.now() - s0;
          parts.push(finishChunk(out.waveform!.data as Float32Array, Array.from(out.durations!.data as BigInt64Array, Number), i === 0));
        }
        const all = withGaps(parts);
        const audio = new Float32Array(all.reduce((n, p) => n + p.length, 0));
        all.reduce((at, p) => (audio.set(p, at), at + p.length), 0);
        seconds += audio.length / SAMPLE_RATE;
        writeFileSync(`${RAW}/${engine}__${voice}__${t.id}.wav`, wav(audio));
      }
    }
    console.log(`${engine}: carga ${(load / 1000).toFixed(1)} s, síntese ${(synth / 1000).toFixed(1)} s para ${seconds.toFixed(0)} s de áudio, RTF ${(synth / 1000 / seconds).toFixed(3)}`);
    await session.release();
  }
}, 1_800_000);
