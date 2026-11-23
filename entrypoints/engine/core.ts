// Núcleo do motor neural, comum ao iframe (main.ts, Zigzag) e ao offscreen document (Chrome). Fonemiza com o espeak,
// sintetiza com o Kokoro q8 num pool de workers WASM e devolve, por trecho da frase, o áudio e os eventos de palavra.
// A reprodução fica em playback.ts.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url'; // sem o ru.data (8,6 MB)
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { DOWNLOAD_FILES, MODEL_PATH, voicePath } from '@/lib/neural/assets';
import { inputIds, prepare, styleFor, wordEvents } from '@/lib/neural/kokoro';
import { normalizePtBR } from '@/lib/neural/normalize';
import type { EngineMessage, EngineRequest, SpeechEvent } from '@/lib/messages';
import { createPlayback } from './playback';
import type { WorkerRequest, WorkerResponse } from './worker';

/**
 * Kokoro com timestamps, numa revisão fixa: as durações por token vêm daqui. No e2e, o offscreen recebe outra base no
 * parâmetro `hf` (o Playwright não intercepta os pedidos dele).
 */
const HF = (import.meta.env.MODE === 'e2e' && new URLSearchParams(location.search).get('hf'))
  || 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29/';
const CACHE = 'kokoro-v1';
const ESPEAK: Record<string, string> = { pt: 'pt-br', es: 'es', en: 'en-us' };

export interface SynthChunk {
  audio: Float32Array;
  events: { at: number; event: SpeechEvent }[];
}

const storing = new Map<string, Promise<void>>();

/**
 * Garante o arquivo do Hugging Face no Cache Storage da extensão. O corpo vai direto para o cache, sem ficar inteiro
 * na memória, e `onBytes` conta os bytes no caminho. Um arquivo pedido de novo enquanto baixa espera o mesmo download.
 */
function store(path: string, onBytes?: (n: number) => void): Promise<void> {
  let p = storing.get(path);
  if (!p) {
    p = (async () => {
      const url = HF + path;
      const cache = await caches.open(CACHE);
      if (await cache.match(url)) return;
      const net = await fetch(url);
      if (!net.ok || !net.body) throw new Error(`${path}: HTTP ${net.status}`);
      const counted = net.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          onBytes?.(chunk.byteLength);
          out.enqueue(chunk);
        },
      }));
      await cache.put(url, new Response(counted));
    })().finally(() => storing.delete(path));
    storing.set(path, p);
  }
  return p;
}

/** Arquivo do Hugging Face, do cache (baixado antes, se faltar). */
async function asset(path: string): Promise<Uint8Array> {
  await store(path);
  const res = await (await caches.open(CACHE)).match(HF + path);
  if (!res) throw new Error(`${path}: fora do cache`);
  return new Uint8Array(await res.arrayBuffer());
}

interface Pool {
  run(ids: BigInt64Array, style: Float32Array, speed: number): Promise<{ audio: Float32Array; durations: Float32Array }>;
}

/** Workers com uma sessão cada; cada trecho vai para o primeiro livre. */
async function createPool(): Promise<Pool> {
  const model = await asset(MODEL_PATH);
  const size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
  const workers = await Promise.all(
    Array.from({ length: size }, () => new Promise<Worker>((resolve, reject) => {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }: MessageEvent<WorkerResponse>) => (data.type === 'ready' ? resolve(w) : reject(new Error(
        data.type === 'error' ? data.error : 'resposta inesperada do worker',
      )));
      w.onerror = (e) => reject(new Error(`worker: ${e.message}`));
      w.postMessage({ type: 'init', model } satisfies WorkerRequest);
    })),
  );

  const idle = [...workers];
  const waiting: ((w: Worker) => void)[] = [];
  const pending = new Map<number, { resolve(r: { audio: Float32Array; durations: Float32Array }): void; reject(e: Error): void }>();
  let nextId = 0;
  for (const w of workers) {
    w.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.type === 'ready' || data.id === undefined) return;
      const p = pending.get(data.id);
      pending.delete(data.id);
      if (data.type === 'done') p?.resolve({ audio: data.audio, durations: data.durations });
      else p?.reject(new Error(data.error));
      const next = waiting.shift();
      if (next) next(w);
      else idle.push(w);
    };
  }
  return {
    run(ids, style, speed) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        const send = (w: Worker) => {
          pending.set(id, { resolve, reject });
          w.postMessage({ type: 'run', id, ids, style, speed } satisfies WorkerRequest, [ids.buffer, style.buffer]);
        };
        const w = idle.shift();
        if (w) send(w);
        else waiting.push(send);
      });
    },
  };
}

let espeakReady: Promise<void> | null = null;
let espeakVoice = '';
let pool: Promise<Pool> | null = null;
/** O pool de workers; se a criação falhar, a próxima chamada tenta de novo em vez de repetir a falha. */
const getPool = () => (pool ??= createPool().catch((e: unknown) => {
  pool = null;
  throw e;
}));
const voices = new Map<string, Promise<Float32Array>>();

async function useEspeak(lang: string) {
  espeakReady ??= initialize({ wasm: espeakWasm, manifest: espeakManifest, data: espeakData });
  await espeakReady;
  const v = ESPEAK[lang.slice(0, 2).toLowerCase()] ?? ESPEAK.pt!;
  if (v !== espeakVoice) {
    await setVoice(v);
    espeakVoice = v;
  }
}

function voice(name: string): Promise<Float32Array> {
  if (!/^[a-z]{2}_[a-z]+$/.test(name)) throw new Error(`voz inválida: ${name}`);
  let v = voices.get(name);
  if (!v) voices.set(name, (v = asset(voicePath(name)).then((b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4))));
  return v;
}

/** Sintetiza uma frase. Trechos de uma frase longa saem em paralelo no pool e voltam na ordem. */
export async function synth(text: string, lang: string, voiceName: string, speed: number): Promise<SynthChunk[]> {
  const [v, p] = await Promise.all([voice(voiceName), getPool(), useEspeak(lang)]);
  const phonemize = lang.startsWith('pt') ? (t: string) => getPhonemes(normalizePtBR(t)) : getPhonemes;
  return Promise.all(
    prepare(text, lang, phonemize).map(async (chunk) => {
      const { audio, durations } = await p.run(inputIds(chunk.tokens), styleFor(v, chunk.tokens.length), speed);
      return { audio, events: wordEvents(chunk, durations) };
    }),
  );
}

/**
 * Baixa o modelo e as vozes, avisando a fração baixada de 1% em 1%, e abre a sessão para o idioma da página. O que já
 * está no cache conta como baixado.
 */
async function download(lang: string, progress: (pct: number) => void) {
  const total = DOWNLOAD_FILES.reduce((n, f) => n + f.bytes, 0);
  let done = 0;
  let last = -1;
  const report = (bytes: number) => {
    const pct = Math.min(100, Math.floor((bytes / total) * 100));
    if (pct !== last) progress((last = pct) / 100);
  };
  report(0);
  for (const f of DOWNLOAD_FILES) {
    let part = 0;
    await store(f.path, (n) => report(done + (part += n)));
    done += f.bytes;
    report(done);
  }
  await Promise.all([getPool(), useEspeak(lang)]);
}

// No e2e, o rastro de cada fala fica em `trace`, com o tempo em ms desde a abertura da página do motor.
export const trace: string[] = [];
export const step = import.meta.env.MODE === 'e2e' ? (s: string) => void trace.push(`${Math.round(performance.now())} ${s}`) : undefined;

/**
 * Motor de um leitor (uma aba): reprodução própria e o download, com as respostas saindo por `send`. O modelo, as
 * vozes e o pool de workers são da página toda.
 */
export function createEngineHost(send: (msg: EngineMessage) => void): (m: EngineRequest) => void {
  const playback = createPlayback(synth, (id, event) => {
    step?.(`${id}: ${event.type}${event.errorMessage ? ` (${event.errorMessage})` : ''}`);
    send({ from: 'fala-engine', type: 'event', id, event });
  }, step);
  return (m) => {
    step?.(`mensagem ${m.type}${m.type === 'speak' ? ` ${m.id}` : ''}`);
    if (m.type === 'speak') playback.speak(m);
    else if (m.type === 'download') {
      download(m.lang, (pct) => send({ from: 'fala-engine', type: 'progress', pct })).then(
        () => send({ from: 'fala-engine', type: 'downloaded' }),
        (e: unknown) => send({ from: 'fala-engine', type: 'download-failed', error: String((e as Error)?.message ?? e) }),
      );
    } else playback[m.type]();
  };
}
