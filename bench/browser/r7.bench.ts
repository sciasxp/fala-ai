// Banca rodada 7: as vozes do Kokoro em espanhol pelo caminho do motor (espeak es do espeak-phonemizer, `prepare` de
// kokoro.ts, frases cortadas como o leitor corta), para comparar com o Kitten em espanhol (bench/gen7.py). Grava
// bench/out/r7/raw/kokoro__<voz>__<texto>.wav; depois, dentro de bench/: .venv/bin/python build_page.py r7. Roda com:
// npx vitest run --config bench/browser/vitest.config.ts bench/browser/r7.bench.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web';
import { it } from 'vitest';
import { inputIds, prepare, SAMPLE_RATE, styleFor } from '../../lib/neural/kokoro';
import { segmentSentences } from '../../lib/text';

const RAW = 'bench/out/r7/raw';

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

it('Kokoro em espanhol', async () => {
  mkdirSync(RAW, { recursive: true });
  ort.env.wasm.numThreads = 1;
  await initialize();
  await setVoice('es');
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync('bench/models/kokoro-web/model_quantized.onnx')), { executionProviders: ['wasm'] });
  const texts = (JSON.parse(readFileSync('bench/texts.json', 'utf8')) as { id: string; lang: string; text: string }[]).filter((t) => t.lang === 'es');
  for (const voice of ['ef_dora', 'em_alex']) {
    const pack = new Float32Array(new Uint8Array(readFileSync(`bench/models/kokoro-web/${voice}.bin`)).buffer);
    for (const t of texts) {
      const parts: Float32Array[] = [];
      const chunks = segmentSentences(t.text, t.lang).flatMap((s) => prepare(t.text.slice(s.start, s.end), t.lang, getPhonemes));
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
      writeFileSync(`${RAW}/kokoro__${voice.slice(3)}__${t.id}.wav`, wav(audio));
    }
  }
}, 900_000);
