// Deslocamento entre o som e as durações, no Kitten e no Kokoro: sintetiza frases com o código do motor, grava o
// áudio e o instante previsto de cada palavra (sem descontar deslocamento nenhum) em bench/out/lead/, e o
// bench/lead_whisper.py compara com o início de cada palavra que o Whisper acha. O Kokoro, cujo deslocamento é conhecido
// (3 quadros, o `- 3` do kokoro de referência), calibra o viés do Whisper. Roda com:
// npx vitest run --config bench/browser/vitest.config.ts bench/browser/lead.bench.ts && bench/.venv-mlx/bin/python bench/lead_whisper.py
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web';
import { it } from 'vitest';
import { createEspeakTie } from '../../lib/neural/espeak';
import { finishChunk, prepare as kPrepare, styleFor as kStyle } from '../../lib/neural/kitten';
import { inputIds, prepare, styleFor } from '../../lib/neural/kokoro';
import { normalizePtBR } from '../../lib/neural/normalize';
import { readNpz } from '../../lib/neural/npz';

const OUT = 'bench/out/lead';
const SR = 24000;
const TEXTS = (JSON.parse(readFileSync('bench/kitten_frases.json', 'utf8')) as string[])
  .filter((t) => t.split(' ').length >= 6 && !/[^\p{Script=Latin}\p{P}\p{N}\s$%]/u.test(t)).slice(0, 30);

/** Instante, em quadros desde o começo do áudio, do primeiro token de cada palavra. */
function predicted(durations: number[], tokens: number[]) {
  const start = [0];
  for (const d of durations) start.push(start.at(-1)! + d);
  return tokens.map((t) => start[t]!);
}

it('áudio e instantes previstos para o Whisper', async () => {
  mkdirSync(OUT, { recursive: true });
  ort.env.wasm.numThreads = 1;
  const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8'));
  const espeak = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data: new Uint8Array(readFileSync('lib/neural/kitten-espeak/data.data')) }, 'pt-br');
  const pack = readNpz(new Uint8Array(readFileSync('bench/models/kitten-mini/voices_pt.npz')));
  const kitten = await ort.InferenceSession.create(new Uint8Array(readFileSync('bench/models/kitten-mini/kitten_tts_2_mini.onnx')), { executionProviders: ['wasm'] });
  await initialize();
  await setVoice('pt-br');
  const kokoro = await ort.InferenceSession.create(new Uint8Array(readFileSync('bench/models/kokoro-web/model_quantized.onnx')), { executionProviders: ['wasm'] });
  const dora = new Float32Array(new Uint8Array(readFileSync('bench/models/kokoro-web/pf_dora.bin')).buffer);
  const index: unknown[] = [];
  const save = (name: string, text: string, audio: Float32Array, words: { charIndex: number; length: number }[], frames: number[]) => {
    writeFileSync(`${OUT}/${name}.f32`, audio);
    index.push({ name, text, words: words.map((w, i) => ({ word: text.slice(w.charIndex, w.charIndex + w.length), at: (frames[i]! * 600) / SR })) });
  };
  for (const [i, text] of TEXTS.entries()) {
    const chunks = kPrepare(text, 'pt-BR', (t) => espeak(t), normalizePtBR);
    if (chunks.length !== 1) continue;
    const c = chunks[0]!;
    for (const voice of ['beatriz', 'rafael']) {
      const out = await kitten.run({
        input_ids: new ort.Tensor('int64', BigInt64Array.from(c.tokens, BigInt), [1, c.tokens.length]),
        style: new ort.Tensor('float32', kStyle(pack[voice]!, c.tokens.length), [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
      });
      const dur = Array.from(out.durations!.data as BigInt64Array, Number);
      // 1º trecho: finishChunk não corta o começo, então o instante continua valendo.
      save(`kitten_${voice}_${i}`, text, finishChunk(out.waveform!.data as Float32Array, dur, true), c.words, predicted(dur, c.words.map((w) => w.token)));
    }
    const [k] = prepare(text, 'pt-BR', (t) => getPhonemes(normalizePtBR(t)));
    const ids = inputIds(k!.tokens);
    const out = await kokoro.run({
      input_ids: new ort.Tensor('int64', ids, [1, ids.length]),
      style: new ort.Tensor('float32', styleFor(dora, k!.tokens.length), [1, 256]),
      speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
    });
    const dur = Array.from(out.durations!.data as Float32Array, (d) => Math.max(1, Math.round(d)));
    save(`kokoro_dora_${i}`, text, out.waveform!.data as Float32Array, k!.words, predicted(dur, k!.words.map((w) => w.token + 1)));
  }
  writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 1));
}, 900_000);
