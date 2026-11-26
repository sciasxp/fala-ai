// Monta o motor neural real (core.ts) para o iframe (main.ts, Zigzag) e o offscreen document (Chrome): os arquivos da
// extensão (espeak), os workers WASM, o cache do navegador e os dois modelos.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url'; // sem o ru.data (8,6 MB)
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { GEPARD_DEV, gepardFiles, MODELS, type ModelId } from '@/lib/neural/catalog';
import kittenData from '@/lib/neural/kitten-espeak/data.data?url';
import kittenManifest from '@/lib/neural/kitten-espeak/manifest.json';
import { createEspeakTie } from '@/lib/neural/espeak';
import { castDoubleToFloat } from '@/lib/neural/onnx-cast';
import { tokens } from '@/lib/neural/kitten';
import type { EspeakTie } from '@/lib/neural/kitten';
import type { Phonemize } from '@/lib/neural/kokoro';
import { createMotor } from './core';
import { openGepardNet, STEP_ON_WASM } from './gepard-net';
import { createGepard } from './models/gepard';
import { createKitten } from './models/kitten';
import { createModelCache } from './model-cache';
import { createKokoro } from './models/kokoro';
import type { NaturalModel, Session } from './models/model';
import { createWorkerPool, reopening, withFallback } from './worker-pool';

// No e2e, o rastro de cada fala fica em `trace`, com o tempo em ms desde a abertura da página do motor.
export const trace: string[] = [];
export const step = import.meta.env.MODE === 'e2e' ? (s: string) => void trace.push(`${Math.round(performance.now())} ${s}`) : undefined;

/**
 * No e2e, o offscreen recebe outra base para os dois modelos no parâmetro `hf` (o Playwright não intercepta os pedidos
 * dele); os caminhos de um e de outro não se repetem.
 */
const HF_OVERRIDE = (import.meta.env.MODE === 'e2e' && new URLSearchParams(location.search).get('hf')) || null;
/** A voz de desenvolvimento do gepard (CC-BY-NC) não está no Hugging Face: vem do servidor local (bench/serve_cors.py). */
const GEPARD_DEV_VOICES = 'http://127.0.0.1:8766/';
const baseOf = (model: ModelId, path: string) =>
  GEPARD_DEV && model === 'gepard' && path === 'voices/gp_dev.bin' ? GEPARD_DEV_VOICES : MODELS[model].base;
const url = (model: ModelId, path: string) => (HF_OVERRIDE ?? baseOf(model, path)) + path;

const cache = createModelCache({
  open: (name) => caches.open(name),
  fetch: (href) => fetch(href),
  url,
});

/**
 * Na página isolada (o offscreen do Chrome, com COOP/COEP no manifesto), o WASM tem threads: 1 worker com até 4 delas
 * faz a primeira frase ~3× mais rápido que 3 workers de 1 thread (fase 9). Fora dela (o Zigzag, que não isola nem o
 * offscreen: fase 12), vários workers de 1 thread.
 */
const cores = navigator.hardwareConcurrency || 4;
const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 1)) : 1;
const size = threads > 1 ? 1 : Math.max(1, Math.min(3, cores - 1));

/** Quanto esperar a GPU abrir e sintetizar o trecho de prova antes de ficar no WASM. */
const GPU_OPEN_MS = 20_000;

/**
 * O modelo vai à GPU? Só o Kitten (~4× mais rápido que o WASM com 4 threads: fase 13), no Chromium (no WebKit, o do
 * Zigzag, não foi medido) e com uma GPU de verdade (o adaptador de reserva é em software).
 */
async function onGpu(id: ModelId): Promise<boolean> {
  if (id !== 'kitten' || !/Chrome\//.test(navigator.userAgent)) return false;
  // Sem os tipos do WebGPU no projeto: só o que a checagem usa.
  type Adapter = { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } };
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
  const adapter = await gpu?.requestAdapter().catch(() => null);
  return !!adapter && !(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter);
}

/** A sessão na GPU, já provada com um trecho curto: o que também compila os shaders antes da primeira frase. */
async function openGpu(model: Uint8Array, spawn: () => Worker): Promise<Session> {
  const open = async () => {
    // O pool não reabre sozinho: um trecho que falhar leva ao WASM (`withFallback`).
    const gpu = await createWorkerPool({ spawn, size: 1, threads: 1, model: castDoubleToFloat(model) });
    const probe = tokens('ˈola');
    const { audio } = await gpu.run(BigInt64Array.from(probe, BigInt), new Float32Array(256), 1);
    if (!audio.length || !audio.every(Number.isFinite)) throw new Error('a GPU devolveu áudio inválido');
    return gpu;
  };
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('a GPU não respondeu')), GPU_OPEN_MS)));
  return Promise.race([open(), late]).finally(() => clearTimeout(timer));
}

async function openPool(id: ModelId, onBroken: () => void): Promise<Session> {
  const model = await cache.asset(id, MODELS[id].model);
  void cache.prune(id).catch((e: unknown) => console.warn('Fala Aí: limpeza do cache', e));
  const wasm = () => {
    step?.(`pool ${id}: ${size} worker(s) × ${threads} thread(s)`);
    return createWorkerPool({
      spawn: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
      size,
      threads,
      model,
      onBroken,
    });
  };
  if (!(await onGpu(id))) return wasm();
  let worker: Worker | undefined;
  const spawn = () => (worker = new Worker(new URL('./webgpu-worker.ts', import.meta.url), { type: 'module' }));
  return withFallback(
    async () => {
      const gpu = await openGpu(model, spawn);
      step?.(`pool ${id}: webgpu`);
      return gpu;
    },
    wasm,
    (e) => {
      worker?.terminate();
      step?.(`pool ${id}: webgpu falhou: ${String((e as Error)?.message ?? e)}`);
      console.warn('Fala Aí: GPU indisponível, voz natural no WASM', e);
    },
  );
}

let espeakReady: Promise<void> | null = null;
let espeakVoice = '';

/** O espeak do espeak-phonemizer, um por página, com a voz do último pedido (o do Kokoro). */
async function phonemizerEspeak(voice: string): Promise<Phonemize> {
  espeakReady ??= initialize({ wasm: espeakWasm, manifest: espeakManifest, data: espeakData });
  await espeakReady;
  if (voice !== espeakVoice) {
    await setVoice(voice);
    espeakVoice = voice;
  }
  return getPhonemes;
}

/** O espeak do Kitten: instância própria, com tie e os dados da revisão do treino (que vão na extensão). */
async function tieEspeak(voice: string): Promise<EspeakTie> {
  const data = new Uint8Array(await (await fetch(kittenData)).arrayBuffer());
  return createEspeakTie(espeakWasm, { files: kittenManifest.files, data }, voice);
}

/** O pool de workers do modelo; se a abertura falhar ou o pool quebrar, a próxima frase abre outro. */
const portsOf = (id: ModelId) => ({ session: reopening((onBroken) => openPool(id, onBroken)), file: (path: string) => cache.asset(id, path) });
const models: Record<ModelId, NaturalModel> = {
  // Com vários workers (sem threads, como no Zigzag), cada frase é cortada nas vírgulas e eles a dividem (fase 12).
  kokoro: createKokoro({ ...portsOf('kokoro'), espeak: phonemizerEspeak }, { cut: size > 1 }),
  kitten: createKitten({ ...portsOf('kitten'), espeak: tieEspeak }, { cut: size > 1 }),
  // O gepard não usa o pool: as redes rodam no WebGPU desta página.
  gepard: createGepard({
    net: (cfg) => openGepardNet((path) => cache.blob('gepard', path), cfg),
    file: (path) => cache.asset('gepard', path),
    blob: (path) => cache.blob('gepard', path),
    log: GEPARD_DEV ? (s) => console.info(`Fala Aí gepard: ${s}`) : undefined,
  }),
};

const files = (model: ModelId) => (model === 'gepard' ? gepardFiles(STEP_ON_WASM) : MODELS[model].files);
export const { synth, createEngineHost } = createMotor({ models, cache, files, step });
