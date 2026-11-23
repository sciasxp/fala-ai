// Teste de runtime dos motores neurais, igual no Node (vitest) e no navegador (index.html): carrega o modelo no ORT
// WASM com 1 thread, como cada worker do motor da extensão, e mede o tempo de cada trecho. O Kokoro usa o próprio
// código do produto (normalizePtBR, prepare); o Kitten mini recebe os tokens do frontend do kittenml (ref.json), e
// a saída é comparada com a do ONNX Runtime nativo em Python. Isto confere o runtime, não o fonemizador do Kitten.
import type * as OrtNs from 'onnxruntime-web';
import { SAMPLE_RATE, inputIds, prepare, styleFor } from '../../lib/neural/kokoro';
import { normalizePtBR } from '../../lib/neural/normalize';

export interface Env {
  ort: typeof OrtNs;
  /** Bytes de um arquivo de bench/models/. */
  load(path: string): Promise<Uint8Array>;
  phonemize(text: string): { phonemes: string; terminator: string }[];
  now(): number;
  log(line: string): void;
}
export interface Row {
  engine: string;
  voice: string;
  text: string;
  synthMs: number;
  audioS: number;
  rtf: number;
  /** Só no Kitten: saída conferida com a do Python. */
  parity?: { samples: boolean; durations: boolean; maxAbs: number };
  audio: Float32Array;
}
export interface Report {
  engine: string;
  loadMs: number;
  modelMb: number;
  rows: Row[];
}

export interface Text {
  id: string;
  lang: string;
  text: string;
}
interface Ref {
  name: string;
  voice: string;
  text: string;
  tokens: number[];
  samples: number;
  durations: number[];
}

const f32 = (b: Uint8Array) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

async function session(env: Env, path: string) {
  env.ort.env.wasm.numThreads = 1;
  const bytes = await env.load(path);
  const t0 = env.now();
  const s = await env.ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
  return { s, loadMs: env.now() - t0, modelMb: bytes.length / 2 ** 20 };
}

export async function kokoro(env: Env, texts: Text[], voices: string[]): Promise<Report> {
  const { s, loadMs, modelMb } = await session(env, 'kokoro-web/model_quantized.onnx');
  const { ort } = env;
  const rows: Row[] = [];
  for (const voice of voices) {
    const style = f32(await env.load(`kokoro-web/${voice}.bin`));
    const run = async (tokens: number[]) => {
      const out = await s.run({
        input_ids: new ort.Tensor('int64', inputIds(tokens), [1, tokens.length + 2]),
        style: new ort.Tensor('float32', styleFor(style, tokens.length), [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
      });
      return new Float32Array(out.waveform!.data as Float32Array);
    };
    const chunksOf = (t: Text) => prepare(t.text, 'pt-BR', (x) => env.phonemize(normalizePtBR(x)));
    await run(chunksOf(texts[0]!)[0]!.tokens); // aquecimento, fora da medição
    for (const t of texts) {
      let synthMs = 0;
      const parts: Float32Array[] = [];
      for (const c of chunksOf(t)) {
        const t0 = env.now();
        parts.push(await run(c.tokens));
        synthMs += env.now() - t0;
      }
      const audio = concat(parts);
      rows.push(row('kokoro-q8', voice, t.id, synthMs, audio));
      env.log(`kokoro ${voice} ${t.id} RTF ${rows.at(-1)!.rtf.toFixed(3)}`);
    }
  }
  await s.release();
  return { engine: 'kokoro-q8', loadMs, modelMb, rows };
}

export async function kitten(env: Env, refAudio: (name: string) => Promise<Float32Array | null>): Promise<Report> {
  const { s, loadMs, modelMb } = await session(env, 'kitten-mini/kitten_tts_2_mini.onnx');
  const { ort } = env;
  const refs: Ref[] = JSON.parse(new TextDecoder().decode(await env.load('kitten-mini/ref.json')));
  const packs = new Map<string, Float32Array>();
  const run = async (voice: string, tokens: number[]) => {
    if (!packs.has(voice)) packs.set(voice, f32(await env.load(`kitten-mini/${voice}.bin`)));
    const pack = packs.get(voice)!;
    const row = Math.min(tokens.length - 1, pack.length / 256 - 1);
    const out = await s.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
      style: new ort.Tensor('float32', pack.slice(row * 256, (row + 1) * 256), [1, 256]),
      speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
    });
    return { audio: new Float32Array(out.waveform!.data as Float32Array), dur: Array.from(out.durations!.data as BigInt64Array, Number) };
  };
  await run(refs[0]!.voice, refs[0]!.tokens); // aquecimento
  const rows: Row[] = [];
  const byKey = new Map<string, Ref[]>();
  for (const r of refs) byKey.set(`${r.voice}|${r.text}`, [...(byKey.get(`${r.voice}|${r.text}`) ?? []), r]);
  for (const [key, group] of byKey) {
    const [voice, text] = key.split('|') as [string, string];
    let synthMs = 0;
    const parts: Float32Array[] = [];
    const parity = { samples: true, durations: true, maxAbs: 0 };
    for (const r of group) {
      const t0 = env.now();
      const { audio, dur } = await run(voice, r.tokens);
      synthMs += env.now() - t0;
      parts.push(audio);
      parity.samples &&= audio.length === r.samples;
      parity.durations &&= dur.length === r.durations.length && dur.every((d, i) => d === r.durations[i]);
      const ref = await refAudio(r.name);
      if (ref && ref.length === audio.length) for (let i = 0; i < ref.length; i++) parity.maxAbs = Math.max(parity.maxAbs, Math.abs(ref[i]! - audio[i]!));
    }
    const audio = concat(parts);
    rows.push({ ...row('kitten-mini-int8', voice, text, synthMs, audio), parity });
    env.log(`kitten ${voice} ${text} RTF ${rows.at(-1)!.rtf.toFixed(3)}`);
  }
  await s.release();
  return { engine: 'kitten-mini-int8', loadMs, modelMb, rows };
}

function concat(parts: Float32Array[]) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}
function row(engine: string, voice: string, text: string, synthMs: number, audio: Float32Array): Row {
  const audioS = audio.length / SAMPLE_RATE;
  return { engine, voice, text, synthMs: Math.round(synthMs), audioS: +audioS.toFixed(2), rtf: synthMs / 1000 / audioS, audio };
}
