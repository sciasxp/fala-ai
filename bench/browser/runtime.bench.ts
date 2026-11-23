// Roda bench/browser/run.ts no Node: npx vitest run --config bench/browser/vitest.config.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web';
import { expect, it } from 'vitest';
import { kitten, kokoro, type Env, type Text } from './run';

const MODELS = 'bench/models';
const texts = (JSON.parse(readFileSync('bench/texts.json', 'utf8')) as Text[]).filter((t) => t.lang === 'pt-BR');

it('Kokoro q8 × Kitten mini no ORT WASM (1 thread)', async () => {
  await initialize();
  await setVoice('pt-br');
  const env: Env = {
    ort,
    load: async (p) => new Uint8Array(readFileSync(`${MODELS}/${p}`)),
    phonemize: getPhonemes,
    now: () => performance.now(),
    log: (l) => console.log(l),
  };
  const refAudio = async (name: string) => {
    const f = `bench/out/browser/ref/${name}.f32`;
    if (!existsSync(f)) return null;
    const b = readFileSync(f);
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  };
  const reports = [await kokoro(env, texts, ['pf_dora', 'pm_alex']), await kitten(env, refAudio)];
  // Os áudios do Node vão para out/browser/js/ (float32, 24 kHz), para a conferência no Python.
  mkdirSync('bench/out/browser/js', { recursive: true });
  for (const r of reports) for (const x of r.rows) writeFileSync(`bench/out/browser/js/${x.engine}__${x.voice}__${x.text}.f32`, x.audio);
  const out = reports.map((r) => ({ ...r, rows: r.rows.map(({ audio: _a, ...rest }) => rest) }));
  writeFileSync('bench/out/browser/node.json', JSON.stringify(out, null, 1));
  expect(reports.every((r) => r.rows.length > 0)).toBe(true);
}, 600_000);
