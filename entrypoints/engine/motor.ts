// Monta o motor neural real (core.ts) para o iframe (main.ts) e o offscreen document: os arquivos da
// extensão (espeak), os workers WASM, o cache do navegador, os modelos e as vozes online.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url'; // sem o ru.data (8,6 MB)
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { browser } from 'wxt/browser';
import type { BackgroundMessage } from '@/lib/messages';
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
import { createOnline } from './models/online';
import { retrying, type NaturalModel, type Session } from './models/model';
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
 * offscreen: fase 12), vários workers de 1 thread, que dividem cada frase cortada nas vírgulas. Com GPU, nada disto
 * vale: um worker só, com a frase inteira (fase 13).
 */
const cores = navigator.hardwareConcurrency || 4;
const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 1)) : 1;
const size = threads > 1 ? 1 : Math.max(1, Math.min(3, cores - 1));

/** Quanto esperar a GPU abrir e sintetizar o trecho de prova antes de ficar no WASM. */
const GPU_OPEN_MS = 20_000;

/**
 * Há uma GPU de verdade para o Kitten e o Kokoro (o adaptador de reserva é em software)? Nela a síntese é ~4× mais
 * rápida que no WASM, no Chrome e no Zigzag (fase 13).
 */
async function hasGpu(): Promise<boolean> {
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
  if (!(await hasGpu())) return wasm();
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

// Os dados são lidos antes: o `initialize` se dá por pronto antes de ler os dele, e uma falha ali não teria nova tentativa.
const startEspeak = retrying(async () => {
  const data = await (await fetch(espeakData)).blob();
  await initialize({ wasm: espeakWasm, manifest: espeakManifest, data });
});
let espeakVoice = '';

/** O espeak do espeak-phonemizer, um por página, com a voz do último pedido (o do Kokoro). */
async function phonemizerEspeak(voice: string): Promise<Phonemize> {
  await startEspeak();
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
  kokoro: createKokoro({ ...portsOf('kokoro'), espeak: phonemizerEspeak }),
  kitten: createKitten({ ...portsOf('kitten'), espeak: tieEspeak }),
  // O gepard não usa o pool: as redes rodam no WebGPU desta página.
  gepard: createGepard({
    net: (cfg) => openGepardNet((path) => cache.blob('gepard', path), cfg),
    file: (path) => cache.asset('gepard', path),
    blob: (path) => cache.blob('gepard', path),
    log: GEPARD_DEV ? (s) => console.info(`Fala Aí gepard: ${s}`) : undefined,
  }),
};

/** No iframe, o token que o Leitor passou para o Motor pedir a chave (lib/online/key-gate.ts); o offscreen não precisa. */
let engineToken: string | undefined;
export const setEngineToken = (token: string) => void (engineToken = token);

/**
 * Voz online: a chave vem do background a cada frase. O offscreen document não tem `storage` (só `runtime`), e assim a
 * chave nunca passa pela página nem pelo Leitor.
 */
const online = createOnline({
  key: async () =>
    String((await browser.runtime.sendMessage({ type: 'online-key', token: engineToken } satisfies BackgroundMessage)) ?? ''),
  fetch: (href, init) => fetch(href, init),
  async decode(bytes) {
    // O contexto só abre o mp3; a taxa de saída é a dele (o mp3 é convertido para ela).
    const buffer = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(bytes);
    return { audio: buffer.getChannelData(0), sampleRate: buffer.sampleRate };
  },
});

const files = (model: ModelId) => (model === 'gepard' ? gepardFiles(STEP_ON_WASM) : MODELS[model].files);
export const { synth, createEngineHost } = createMotor({ models, online, cache, files, step });
