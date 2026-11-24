// Fase 9: medida do tempo até a primeira fala (TTFA) e dos engasgos, comum aos testes ttfa*.bench.ts. Mede no ORT WASM o
// tempo de cada trecho e simula o motor com esses tempos: pool de POOL workers (o primeiro livre pega o próximo
// trecho, na ordem), e o leitor pede as LOOKAHEAD frases seguintes quando uma começa a tocar.
import { readFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web';
import { createEspeakTie } from '../../lib/neural/espeak';
import * as kitten from '../../lib/neural/kitten';
import * as kokoro from '../../lib/neural/kokoro';
import { normalizePtBR } from '../../lib/neural/normalize';
import { normalizeEnUS } from '../../lib/neural/normalize-en';
import { readNpz } from '../../lib/neural/npz';
import { segmentSentences } from '../../lib/text';

export const POOL = 3;
const LOOKAHEAD = 3;
const SR = 24000;

export interface Chunk { ms: number; s: number }
/** Um motor: texto de um pedaço → tokens dos trechos dele; tokens → amostras de áudio. */
export interface Engine { name: string; lang: string; texts: { id: string; text: string }[]; tokens(text: string): number[][]; run(tokens: number[], first: boolean): Promise<number>; release(): Promise<void> }

export const sentencesOf = (text: string, lang: string) => segmentSentences(text, lang).map((x) => text.slice(x.start, x.end));

/** Mede cada trecho de cada frase, em ordem (com uma execução de aquecimento antes). */
export async function measure(engine: Engine, sentences: number[][][]): Promise<Chunk[][]> {
  await engine.run(sentences[0]![0]!, true);
  const out: Chunk[][] = [];
  for (const chunks of sentences) {
    const row: Chunk[] = [];
    for (const [i, t] of chunks.entries()) {
      const t0 = performance.now();
      const n = await engine.run(t, i === 0);
      row.push({ ms: performance.now() - t0, s: n / SR });
    }
    out.push(row);
  }
  return out;
}

/**
 * O motor com os tempos medidos. `stream` falso: a frase toca só com todos os trechos prontos (o motor de hoje);
 * verdadeiro: cada trecho toca assim que fica pronto e o anterior acaba.
 */
export function simulate(sentences: Chunk[][], stream: boolean) {
  const free = Array<number>(POOL).fill(0);
  const sentenceStart: number[] = [];
  let end = 0;
  let stall = 0;
  let stalls = 0;
  let first = -1;
  const play = (ready: number, s: number) => {
    const at = Math.max(ready, end);
    if (first < 0) first = at;
    else if (ready > end + 0.01) {
      stall += ready - end;
      stalls++;
    }
    end = at + s;
    return at;
  };
  for (const [i, chunks] of sentences.entries()) {
    const asked = i <= LOOKAHEAD ? 0 : sentenceStart[i - LOOKAHEAD]!;
    const ready = chunks.map((c) => {
      const w = free.indexOf(Math.min(...free));
      return (free[w] = Math.max(asked, free[w]!) + c.ms / 1000);
    });
    if (stream) sentenceStart.push(chunks.map((c, k) => play(ready[k]!, c.s))[0]!);
    else sentenceStart.push(play(Math.max(...ready), chunks.reduce((n, c) => n + c.s, 0)));
  }
  return { ttfa: first, stall, stalls };
}

export async function kittenEngine(file = 'kitten_tts_2_mini_int4.onnx'): Promise<Engine> {
  const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8'));
  const espeak = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data: new Uint8Array(readFileSync('lib/neural/kitten-espeak/data.data')) }, 'pt-br');
  const pack = readNpz(new Uint8Array(readFileSync('bench/models/kitten-mini/voices_pt.npz')));
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(`bench/models/kitten-mini/${file}`)), { executionProviders: ['wasm'] });
  return {
    name: 'kitten',
    lang: 'pt-BR',
    texts: texts('pt-BR'),
    tokens: (text) => kitten.prepare(text, 'pt-BR', espeak, normalizePtBR).map((c) => c.tokens),
    async run(tokens, first) {
      const out = await session.run({
        input_ids: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
        style: new ort.Tensor('float32', kitten.styleFor(pack.beatriz!, tokens.length), [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
      });
      return kitten.finishChunk(out.waveform!.data as Float32Array, Array.from(out.durations!.data as BigInt64Array, Number), first).length;
    },
    release: () => session.release(),
  };
}

export async function kokoroEngine(): Promise<Engine> {
  await initialize();
  await setVoice('en-us');
  const b = readFileSync('bench/models/kokoro-web/am_michael.bin');
  const voice = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync('bench/models/kokoro-web/model_quantized.onnx')), { executionProviders: ['wasm'] });
  return {
    name: 'kokoro',
    lang: 'en-US',
    texts: texts('en-US'),
    tokens: (text) => kokoro.prepare(text, 'en-US', (x) => getPhonemes(normalizeEnUS(x))).map((c) => c.tokens),
    async run(tokens) {
      const out = await session.run({
        input_ids: new ort.Tensor('int64', kokoro.inputIds(tokens), [1, tokens.length + 2]),
        style: new ort.Tensor('float32', kokoro.styleFor(voice, tokens.length), [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
      });
      return (out.waveform!.data as Float32Array).length;
    },
    release: () => session.release(),
  };
}

function texts(lang: string) {
  return (JSON.parse(readFileSync('bench/texts.json', 'utf8')) as { id: string; lang: string; text: string }[]).filter((t) => t.lang === lang);
}
