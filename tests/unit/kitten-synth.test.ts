// O Modelo Kitten do motor (entrypoints/engine/models/kitten.ts) com as peças de verdade no Node: o espeak com os
// dados que vão na extensão, o .npz de vozes e o ORT WASM com 1 thread. O modelo e as vozes ficam fora do git
// (bench/models/kitten-mini/); sem eles, o teste é pulado.
// KITTEN_WAV=/caminho/saida.f32 grava o áudio (float32, 24 kHz) para ouvir.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createKitten } from '../../entrypoints/engine/models/kitten';
import { createEspeakTie } from '../../lib/neural/espeak';
import { ortSession } from './ort-session';

const DIR = 'bench/models/kitten-mini';
const present = existsSync(`${DIR}/kitten_tts_2_mini.onnx`) && existsSync(`${DIR}/voices_pt.npz`);

describe.skipIf(!present)('síntese do Kitten', () => {
  it('uma frase de dois trechos sai com fala, sem NaN e com as palavras em ordem', async () => {
    const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8'));
    const data = new Uint8Array(readFileSync('lib/neural/kitten-espeak/data.data'));
    const session = ortSession(`${DIR}/kitten_tts_2_mini.onnx`, 1);
    const model = createKitten({
      session: () => session,
      file: async (path) => new Uint8Array(readFileSync(`${DIR}/${path}`)),
      espeak: (voice) => createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data }, voice),
    });

    // Passa dos 350 fonemas e vira dois trechos.
    const sentence = 'O INSS pagou R$ 49,90 em 2026, e a Prof. Ana foi até a Av. Brasil buscar o relatório do IBGE sobre a chuva. '
      + 'Depois ela voltou para casa, fez um café bem forte e ficou lendo até a hora de dormir, sem pressa nenhuma. '
      + 'No dia seguinte acordou cedo, abriu a janela e viu que o sol tinha voltado, então saiu para caminhar pela praia com o cachorro.';
    const chunks = await model.synth(sentence, 'pt-BR', 'kt_beatriz', 1);
    expect(chunks.length).toBe(2);
    for (const c of chunks) {
      // Palavras em ordem (o "R" de "R$" começa junto com o número), dentro do áudio do trecho.
      const at = c.events.map((e) => e.at);
      at.slice(1).forEach((x, k) => expect(x).toBeGreaterThanOrEqual(at[k]!));
      expect(new Set(at).size).toBeGreaterThan(at.length - 3);
      expect(at.at(-1)!).toBeLessThan(c.audio.length / c.sampleRate);
      expect(c.audio.length).toBeGreaterThan(c.sampleRate); // mais de 1 s de fala por trecho
      expect(c.audio.every(Number.isFinite)).toBe(true);
      expect(c.audio.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeGreaterThan(0.05);
    }
    if (process.env.KITTEN_WAV) writeFileSync(process.env.KITTEN_WAV, Buffer.concat(chunks.map((c) => Buffer.from(c.audio.buffer))));
  }, 120_000);
});
