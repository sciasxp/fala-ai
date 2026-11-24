// Banca rodada 6 (fase 6): Michael e Heart pelo caminho do motor, com e sem o normalizador en, nos textos en4 e en5,
// cortados em frases como o leitor corta (`segmentSentences`). Grava bench/out/r6/raw/<motor>__<voz>__<texto>.wav, com
// motor "kokoro" (sem o normalizador) ou "kokoronorm"; depois, dentro de bench/: .venv/bin/python build_page.py r6.
// Roda com: npx vitest run --config bench/browser/vitest.config.ts bench/browser/r6.bench.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web';
import { it } from 'vitest';
import { inputIds, prepare, SAMPLE_RATE, styleFor } from '../../lib/neural/kokoro';
import { normalizeEnUS } from '../../lib/neural/normalize-en';
import { segmentSentences } from '../../lib/text';

const RAW = 'bench/out/r6/raw';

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

it('Kokoro em inglês, com e sem o normalizador', async () => {
  mkdirSync(RAW, { recursive: true });
  ort.env.wasm.numThreads = 1;
  await initialize();
  await setVoice('en-us');
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync('bench/models/kokoro-web/model_quantized.onnx')), { executionProviders: ['wasm'] });
  const texts = (JSON.parse(readFileSync('bench/texts.json', 'utf8')) as { id: string; lang: string; text: string }[]).filter((t) => ['en4', 'en5'].includes(t.id));
  for (const voice of ['am_michael', 'af_heart']) {
    const pack = new Float32Array(new Uint8Array(readFileSync(`bench/models/kokoro-web/${voice}.bin`)).buffer);
    for (const t of texts) for (const [engine, phonemize] of [
      ['kokoro', getPhonemes],
      ['kokoronorm', (s: string) => getPhonemes(normalizeEnUS(s))],
    ] as const) {
      const parts: Float32Array[] = [];
      const chunks = segmentSentences(t.text, t.lang).flatMap((s) => prepare(t.text.slice(s.start, s.end), t.lang, phonemize));
      for (const c of chunks) {
        const ids = inputIds(c.tokens);
        const out = await session.run({
          input_ids: new ort.Tensor('int64', ids, [1, ids.length]),
          style: new ort.Tensor('float32', styleFor(pack, c.tokens.length), [1, 256]),
          speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
        });
        parts.push(out.waveform!.data as Float32Array);
      }
      const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      parts.reduce((at, p) => (audio.set(p, at), at + p.length), 0);
      writeFileSync(`${RAW}/${engine}__${voice.slice(3)}__${t.id}.wav`, wav(audio));
    }
  }
}, 900_000);
