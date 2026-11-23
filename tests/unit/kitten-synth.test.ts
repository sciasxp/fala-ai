// O caminho do Kitten no motor (synthKitten em entrypoints/engine/core.ts), montado com as mesmas peças no Node: o
// espeak com os dados que vão na extensão, o normalizador, o fonemizador, o .npz de vozes, o ORT WASM com 1 thread e o
// pós-processamento. O modelo e as vozes ficam fora do git (bench/models/kitten-mini/); sem eles, o teste é pulado.
// KITTEN_WAV=/caminho/saida.f32 grava o áudio (float32, 24 kHz) para ouvir.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web/wasm';
import { describe, expect, it } from 'vitest';
import { createEspeakTie } from '../../lib/neural/espeak';
import { finishChunk, prepare, SAMPLE_RATE, styleFor, wordEvents, withGaps } from '../../lib/neural/kitten';
import { normalizePtBR } from '../../lib/neural/normalize';
import { readNpz } from '../../lib/neural/npz';

const DIR = 'bench/models/kitten-mini';
const present = existsSync(`${DIR}/kitten_tts_2_mini.onnx`) && existsSync(`${DIR}/voices_pt.npz`);

describe.skipIf(!present)('síntese do Kitten', () => {
  it('uma frase de dois trechos sai com fala, sem NaN e com o silêncio entre eles', async () => {
    const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8'));
    const data = new Uint8Array(readFileSync('lib/neural/kitten-espeak/data.data'));
    const espeak = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data }, 'pt-br');
    const pack = readNpz(new Uint8Array(readFileSync(`${DIR}/voices_pt.npz`)));
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(`${DIR}/kitten_tts_2_mini.onnx`)), { executionProviders: ['wasm'] });

    // Passa dos 350 fonemas e vira dois trechos.
    const sentence = 'O INSS pagou R$ 49,90 em 2026, e a Prof. Ana foi até a Av. Brasil buscar o relatório do IBGE sobre a chuva. '
      + 'Depois ela voltou para casa, fez um café bem forte e ficou lendo até a hora de dormir, sem pressa nenhuma. '
      + 'No dia seguinte acordou cedo, abriu a janela e viu que o sol tinha voltado, então saiu para caminhar pela praia com o cachorro.';
    const chunks0 = prepare(sentence, 'pt-BR', espeak, normalizePtBR);
    expect(chunks0.length).toBe(2);
    const parts = await Promise.all(chunks0.map(async (chunk, i) => {
      const t = chunk.tokens;
      const out = await session.run({
        input_ids: new ort.Tensor('int64', BigInt64Array.from(t, BigInt), [1, t.length]),
        style: new ort.Tensor('float32', styleFor(pack.beatriz!, t.length), [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
      });
      // Como o worker: as durações do Kitten vêm em int64.
      const durations = Float32Array.from(out.durations!.data as ArrayLike<number | bigint>, Number);
      expect(durations).toHaveLength(t.length);
      const wave = new Float32Array(out.waveform!.data as Float32Array);
      const audio = finishChunk(wave, durations, i === 0);
      // Palavras em ordem (o "R" de "R$" começa junto com o número), dentro do áudio do trecho.
      const at = wordEvents(chunk, durations, wave.length, i === 0).map((e) => e.at);
      at.slice(1).forEach((x, k) => expect(x).toBeGreaterThanOrEqual(at[k]!));
      expect(new Set(at).size).toBeGreaterThan(at.length - 3);
      expect(at.at(-1)!).toBeLessThan(audio.length / SAMPLE_RATE);
      return audio;
    }));
    const chunks = withGaps(parts);
    expect(chunks[0]!.length).toBe(parts[0]!.length + 0.15 * SAMPLE_RATE);
    for (const c of chunks) {
      expect(c.length).toBeGreaterThan(SAMPLE_RATE); // mais de 1 s de fala por trecho
      expect(c.every(Number.isFinite)).toBe(true);
      expect(c.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeGreaterThan(0.05);
    }
    if (process.env.KITTEN_WAV) writeFileSync(process.env.KITTEN_WAV, Buffer.concat(chunks.map((c) => Buffer.from(c.buffer))));
  }, 120_000);
});
