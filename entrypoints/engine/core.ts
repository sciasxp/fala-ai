// Núcleo do motor neural, comum ao iframe (main.ts, Zigzag) e ao offscreen document (Chrome). Fonemiza com o espeak,
// sintetiza com o Kokoro q8 ou o Kitten 2 mini (o modelo é o da voz) num pool de workers WASM por modelo e devolve, por
// trecho da frase, o áudio e os eventos de palavra. A reprodução fica em playback.ts.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url'; // sem o ru.data (8,6 MB)
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { KITTEN_VOICES_PATH, modelOf, MODELS, voicePath, type ModelId } from '@/lib/neural/catalog';
import kittenData from '@/lib/neural/kitten-espeak/data.data?url';
import kittenManifest from '@/lib/neural/kitten-espeak/manifest.json';
import { createEspeakTie } from '@/lib/neural/espeak';
import { finishChunk, prepare as kittenPrepare, styleFor as kittenStyle, wordEvents as kittenWordEvents, withGaps, type EspeakTie } from '@/lib/neural/kitten';
import { inputIds, prepare, styleFor, wordEvents } from '@/lib/neural/kokoro';
import { readNpz } from '@/lib/neural/npz';
import { normalizePtBR } from '@/lib/neural/normalize';
import { normalizeEnUS } from '@/lib/neural/normalize-en';
import type { EngineMessage, EngineRequest, SpeechEvent } from '@/lib/messages';
import { createPlayback } from './playback';
import type { WorkerRequest, WorkerResponse } from './worker';

/**
 * No e2e, o offscreen recebe outra base para os dois modelos no parâmetro `hf` (o Playwright não intercepta os pedidos
 * dele); os caminhos de um e de outro não se repetem.
 */
const HF_OVERRIDE = (import.meta.env.MODE === 'e2e' && new URLSearchParams(location.search).get('hf')) || null;
const url = (model: ModelId, path: string) => (HF_OVERRIDE ?? MODELS[model].base) + path;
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
function store(model: ModelId, path: string, onBytes?: (n: number) => void): Promise<void> {
  const key = `${model}:${path}`;
  let p = storing.get(key);
  if (!p) {
    p = (async () => {
      const href = url(model, path);
      const cache = await caches.open(MODELS[model].cache);
      if (await cache.match(href)) return;
      const net = await fetch(href);
      if (!net.ok || !net.body) throw new Error(`${path}: HTTP ${net.status}`);
      const counted = net.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          onBytes?.(chunk.byteLength);
          out.enqueue(chunk);
        },
      }));
      await cache.put(href, new Response(counted));
    })().finally(() => storing.delete(key));
    storing.set(key, p);
  }
  return p;
}

/** Arquivo do Hugging Face, do cache (baixado antes, se faltar). */
async function asset(model: ModelId, path: string): Promise<Uint8Array> {
  await store(model, path);
  const res = await (await caches.open(MODELS[model].cache)).match(url(model, path));
  if (!res) throw new Error(`${path}: fora do cache`);
  return new Uint8Array(await res.arrayBuffer());
}

interface Pool {
  run(ids: BigInt64Array, style: Float32Array, speed: number): Promise<{ audio: Float32Array; durations: Float32Array }>;
}

/** Apaga do cache o que o modelo não usa mais (o Kitten int8, trocado pelo int4 na fase 8). */
async function prune(model: ModelId) {
  const cache = await caches.open(MODELS[model].cache);
  const keep = new Set(MODELS[model].files.map((f) => url(model, f.path)));
  for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
}

/**
 * Workers com uma sessão cada; cada trecho vai para o primeiro livre. Na página isolada (o offscreen do Chrome, com
 * COOP/COEP no manifesto), o WASM tem threads: 1 worker com até 4 delas faz a primeira frase ~3× mais rápido que 3
 * workers de 1 thread (fase 9). Fora dela (o iframe no Zigzag), vários workers de 1 thread em frases diferentes.
 */
async function createPool(id: ModelId): Promise<Pool> {
  const model = await asset(id, MODELS[id].model);
  void prune(id).catch((e: unknown) => console.warn('Fala Aí: limpeza do cache', e));
  const cores = navigator.hardwareConcurrency || 4;
  const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 1)) : 1;
  const size = threads > 1 ? 1 : Math.max(1, Math.min(3, cores - 1));
  step?.(`pool ${id}: ${size} worker(s) × ${threads} thread(s)`);
  const workers = await Promise.all(
    Array.from({ length: size }, () => new Promise<Worker>((resolve, reject) => {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }: MessageEvent<WorkerResponse>) => (data.type === 'ready' ? resolve(w) : reject(new Error(
        data.type === 'error' ? data.error : 'resposta inesperada do worker',
      )));
      w.onerror = (e) => reject(new Error(`worker: ${e.message}`));
      w.postMessage({ type: 'init', model, threads } satisfies WorkerRequest);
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
const pools = new Map<ModelId, Promise<Pool>>();
/** O pool de workers do modelo; se a criação falhar, a próxima chamada tenta de novo em vez de repetir a falha. */
function getPool(id: ModelId): Promise<Pool> {
  let p = pools.get(id);
  if (!p) {
    pools.set(id, (p = createPool(id).catch((e: unknown) => {
      pools.delete(id);
      throw e;
    })));
  }
  return p;
}
const voices = new Map<string, Promise<Float32Array>>();
let kittenPack: Promise<Record<string, Float32Array>> | null = null;
let kittenEspeak: Promise<EspeakTie> | null = null;

/** O espeak do Kitten: instância própria, com tie e os dados da revisão do treino (que vão na extensão). */
function useKittenEspeak(): Promise<EspeakTie> {
  return (kittenEspeak ??= (async () => {
    const data = new Uint8Array(await (await fetch(kittenData)).arrayBuffer());
    return createEspeakTie(espeakWasm, { files: kittenManifest.files, data }, 'pt-br');
  })().catch((e: unknown) => {
    kittenEspeak = null;
    throw e;
  }));
}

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
  if (!v) {
    if (modelOf(name) === 'kitten') {
      // As vozes do Kitten vêm num .npz só; `kt_beatriz` é a entrada `beatriz`.
      kittenPack ??= asset('kitten', KITTEN_VOICES_PATH).then(readNpz).catch((e: unknown) => {
        kittenPack = null;
        throw e;
      });
      v = kittenPack.then((pack) => {
        const row = pack[name.slice(3)];
        if (!row) throw new Error(`voz ${name} fora do .npz`);
        return row;
      });
    } else v = asset('kokoro', voicePath(name)).then((b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4));
    voices.set(name, v);
    v.catch(() => voices.delete(name)); // falha não fica guardada
  }
  return v;
}

/** Kitten: só pt-BR. */
async function synthKitten(text: string, lang: string, voiceName: string, speed: number): Promise<SynthChunk[]> {
  const [v, p, espeak] = await Promise.all([voice(voiceName), getPool('kitten'), useKittenEspeak()]);
  const parts = await Promise.all(
    kittenPrepare(text, lang, espeak, normalizePtBR).map(async (chunk, i) => {
      const { tokens } = chunk;
      const { audio, durations } = await p.run(BigInt64Array.from(tokens, BigInt), kittenStyle(v, tokens.length), speed);
      return { audio: finishChunk(audio, durations, i === 0), events: kittenWordEvents(chunk, durations, audio.length, i === 0) };
    }),
  );
  const audios = withGaps(parts.map((c) => c.audio));
  return parts.map((c, i) => ({ audio: audios[i]!, events: c.events }));
}

/** Sintetiza uma frase. Trechos de uma frase longa saem em paralelo no pool e voltam na ordem. */
export async function synth(text: string, lang: string, voiceName: string, speed: number): Promise<SynthChunk[]> {
  if (modelOf(voiceName) === 'kitten') return synthKitten(text, lang, voiceName, speed);
  const [v, p] = await Promise.all([voice(voiceName), getPool('kokoro'), useEspeak(lang)]);
  const normalize = lang.startsWith('pt') ? normalizePtBR : lang.startsWith('en') ? normalizeEnUS : undefined;
  const phonemize = normalize ? (t: string) => getPhonemes(normalize(t)) : getPhonemes;
  return Promise.all(
    prepare(text, lang, phonemize).map(async (chunk) => {
      const { audio, durations } = await p.run(inputIds(chunk.tokens), styleFor(v, chunk.tokens.length), speed);
      return { audio, events: wordEvents(chunk, durations) };
    }),
  );
}

/**
 * Baixa o modelo pedido e as vozes dele, avisando a fração baixada de 1% em 1%, e
 * abre a sessão. O que já está no cache conta como baixado.
 */
async function download(model: ModelId, lang: string, progress: (pct: number) => void) {
  const files = MODELS[model].files;
  const total = files.reduce((n, f) => n + f.bytes, 0);
  let done = 0;
  let last = -1;
  const report = (bytes: number) => {
    const pct = Math.min(100, Math.floor((bytes / total) * 100));
    if (pct !== last) progress((last = pct) / 100);
  };
  report(0);
  step?.(`download ${model}: início`);
  for (const f of files) {
    let part = 0;
    await store(model, f.path, (n) => report(done + (part += n)));
    done += f.bytes;
    report(done);
    step?.(`download ${model}: ${f.path} no cache`);
  }
  await Promise.all([getPool(model), model === 'kitten' ? useKittenEspeak() : useEspeak(lang)]);
  step?.(`download ${model}: sessão pronta`);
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
      download(m.model, m.lang, (pct) => send({ from: 'fala-engine', type: 'progress', pct })).then(
        () => send({ from: 'fala-engine', type: 'downloaded' }),
        (e: unknown) => send({ from: 'fala-engine', type: 'download-failed', error: String((e as Error)?.message ?? e) }),
      );
    } else playback[m.type]();
  };
}
