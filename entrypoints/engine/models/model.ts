// Modelo de voz natural (Kokoro, Kitten): o que o motor pede a cada modelo e o que dá a ele. Tudo o que muda de um
// modelo para o outro (vozes, espeak, normalizador, trechos, estilo, cortes, tempo das palavras, sample rate) fica
// dentro do modelo; o motor só escolhe o modelo da voz e entrega a sessão, os arquivos e o espeak.
import type { SpeechEvent } from '../../../lib/messages';
import type { OnlineCharge } from '../../../lib/online/spend';

/** Um trecho de uma frase sintetizada: o áudio e o instante (s, desde o começo do trecho) de cada palavra. */
export interface SynthChunk {
  audio: Float32Array;
  sampleRate: number;
  events: { at: number; event: SpeechEvent }[];
  /** Silêncio (s) a mais depois deste trecho quando a frase fecha um parágrafo (pause.ts). */
  pad?: number;
  /** O custo do trecho, quando ele veio de uma voz online paga ou grátis. */
  charge?: OnlineCharge;
}

/** A sessão ONNX do modelo (no app, o pool de workers). As durações vêm uma por token de entrada. */
export interface Session {
  /** Vários workers dividem uma frase: o modelo a corta nas pausas internas (WASM sem threads, fase 12). */
  readonly split?: boolean;
  run(ids: BigInt64Array, style: Float32Array, speed: number): Promise<{ audio: Float32Array; durations: Float32Array }>;
}

/** O que o motor dá a um modelo. `espeak` abre (ou reusa) o espeak na voz pedida; o modelo escolhe a voz. */
export interface ModelPorts<Espeak> {
  session(): Promise<Session>;
  /** Um arquivo do modelo no Hugging Face, do cache. */
  file(path: string): Promise<Uint8Array>;
  espeak(voice: string): Promise<Espeak>;
}

export interface NaturalModel {
  /**
   * Sintetiza uma frase, um trecho por promessa, na ordem: os trechos saem em paralelo na sessão e cada um resolve
   * quando fica pronto, para a reprodução tocar o primeiro sem esperar os outros (fase 12). `voice` é o id do catálogo
   * sem o `neural:` (`pf_dora`, `kt_beatriz`).
   */
  parts(text: string, lang: string, voice: string, speed: number): Promise<Promise<SynthChunk>[]>;
  /** A frase inteira: `parts` com todos os trechos prontos. */
  synth(text: string, lang: string, voice: string, speed: number): Promise<SynthChunk[]>;
  /** Abre a sessão e o espeak do idioma, para a primeira frase não esperar. */
  prepare(lang: string): Promise<void>;
}

/** Completa um modelo com `synth`, a partir de `parts`. */
export function withWhole(model: Omit<NaturalModel, 'synth'>): NaturalModel {
  return { ...model, synth: async (...a) => Promise.all(await model.parts(...a)) };
}

/** Guarda a promessa de `make`; se ela falhar, a próxima chamada tenta de novo em vez de repetir a falha. */
export function retrying<T>(make: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => (p ??= make().catch((e: unknown) => {
    p = null;
    throw e;
  }));
}
