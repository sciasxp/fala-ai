// Contrato das mensagens entre o service worker e o content script.

import type { ModelId } from './neural/catalog';
import type { OnlineCharge, Reading } from './online/spend';
import type { VoiceInfo } from './voice-info';

export type { VoiceInfo };

/** Erro do motor neural quando o navegador não deixa o áudio tocar sem um clique na página (Safari). */
export const AUTOPLAY_BLOCKED = 'o navegador bloqueou o áudio: falta um clique na página';

export interface SpeechEvent {
  type: string; // 'start' | 'word' | 'end' | 'error' | 'interrupted' | ...
  charIndex?: number;
  length?: number;
  errorMessage?: string;
}

/** Pedido de síntese ao app do Safari (SystemSpeech.swift). */
export interface MacSynth {
  type: 'synth';
  text: string;
  voice: string;
  lang: string;
  speed: number;
}

export type BackgroundMessage =
  | { type: 'voices' }
  | { type: 'speak'; id: number; text: string; rate: number; volume: number; voiceName: string; lang: string }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'stop' }
  /** Safari: sintetiza uma frase com uma voz do Mac, pelo app (mac-speech.ts). A resposta é a do app. */
  | { type: 'mac-synth'; req: MacSynth }
  /** Onde roda o motor neural: offscreen document onde a API existe (toca sem gesto) ou iframe na página. */
  | { type: 'engine-kind' }
  /** Pedido do leitor ao motor no offscreen, repassado pelo background com o id da aba. Responde `{ error? }`. */
  | { type: 'engine'; req: EngineRequest }
  /** O leitor descartou o motor depois de uma falha: o offscreen esquece a reprodução desta aba. */
  | { type: 'engine-reset' }
  /** Evento do offscreen para o leitor de uma aba; o background entrega. */
  | { type: 'offscreen-out'; tabId: number; msg: EngineMessage }
  /**
   * O Motor pede a chave do OpenRouter para uma voz online. O offscreen a recebe; o iframe, só com o token que o
   * Leitor passou a ele (lib/online/key-gate.ts). Os outros recebem vazio.
   */
  | { type: 'online-key'; token?: string }
  /** O Leitor pede o token que dá ao iframe do Motor o direito de ler a chave do OpenRouter. */
  | { type: 'engine-token' }
  /** O link "Vozes online" dos Ajustes: abre a página de opções, onde fica a chave. */
  | { type: 'open-options' }
  /** Um modelo natural terminou de baixar: só o background grava a lista deles. */
  | { type: 'model-downloaded'; model: ModelId }
  /** O Leitor soma ao histórico o custo de uma frase online; a resposta é o gasto da leitura até aqui (US$). */
  | { type: 'online-charge'; reading: Reading; charge: OnlineCharge }
  /** A página de opções apaga o histórico de gastos. */
  | { type: 'spend-clear' };

/** Do background para o offscreen document. `trace` só existe no e2e. */
export type OffscreenRequest =
  | { target: 'offscreen'; type: 'request'; tabId: number; req: EngineRequest }
  | { target: 'offscreen'; type: 'drop'; tabId: number }
  | { target: 'offscreen'; type: 'trace' };

/** 'only': lê só o trecho selecionado; 'from': começa no trecho e segue até o fim. */
export type SelectionMode = 'only' | 'from';

export type ContentMessage =
  | { type: 'toggle' }
  | { type: 'read-page' }
  | { type: 'focus' }
  | { type: 'read-selection'; mode: SelectionMode }
  | { type: 'speech-event'; id: number; event: SpeechEvent }
  | { type: 'engine'; msg: EngineMessage };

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

/**
 * Mensagens entre o leitor (página) e o motor neural: por postMessage com o iframe, ou pelo background com o
 * offscreen document.
 */
export type EngineRequest =
  | { to: 'fala-engine'; type: 'speak'; id: number; text: string; lang: string; voice: string; speed: number; volume: number; next: string[]; paragraphEnd?: boolean }
  | { to: 'fala-engine'; type: 'pause' | 'resume' | 'stop' }
  /** Só sintetiza a frase, sem tocar (o iframe do Safari: lib/page-playback.ts). `synth` numera o pedido; `speed` só
   * serve às vozes do Mac: o Motor sintetiza sempre a 1×. */
  | { to: 'fala-engine'; type: 'synth'; synth: number; text: string; lang: string; voice: string; speed: number }
  /** Baixa o modelo e as vozes dele para o cache e já abre a sessão, para a primeira frase natural não esperar. */
  | { to: 'fala-engine'; type: 'download'; model: ModelId; lang: string };

/** O que o Leitor manda ao iframe do Motor: os pedidos e, logo depois do `ready`, o token da chave do OpenRouter. */
export type EngineFrameRequest = EngineRequest | { to: 'fala-engine'; type: 'token'; token: string };

export type EngineMessage =
  | { from: 'fala-engine'; type: 'ready' }
  | { from: 'fala-engine'; type: 'event'; id: number; event: SpeechEvent }
  /** Fração baixada (0 a 1), de 1% em 1%. */
  | { from: 'fala-engine'; type: 'progress'; pct: number }
  | { from: 'fala-engine'; type: 'downloaded' }
  /** Uma frase online ficou pronta e custou isto (estimado). */
  | { from: 'fala-engine'; type: 'charge'; charge: OnlineCharge }
  | { from: 'fala-engine'; type: 'download-failed'; error: string }
  /** Um trecho do pedido `synth`, na ordem; `null` numa frase sem nada para falar. */
  | { from: 'fala-engine'; type: 'chunk'; synth: number; chunk: SynthChunk | null; last: boolean }
  | { from: 'fala-engine'; type: 'synth-failed'; synth: number; error: string };
