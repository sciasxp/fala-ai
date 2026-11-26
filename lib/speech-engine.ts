// Motores de fala do leitor: o do sistema (chrome.tts, pelo service worker, aqui) e o natural (lib/neural-engine.ts).
// Os dois falam uma frase por vez e devolvem eventos `start`, `word`,
// `end` e `error` com o `id` dela.

import { browser } from 'wxt/browser';
import type { BackgroundMessage, ContentMessage, SpeechEvent } from './messages';

export interface SpeakRequest {
  id: number;
  text: string;
  rate: number;
  volume: number;
  voiceName: string;
  lang: string;
  /** As próximas frases, para o motor neural sintetizar antes da hora. O do sistema ignora. */
  next: string[];
  /** A frase fecha um parágrafo ou é um título: o motor neural mantém a pausa longa depois dela. */
  paragraphEnd?: boolean;
}

export interface SpeechEngine {
  /** O primeiro som pode levar segundos (download e sessão do modelo): o leitor não espera eventos logo de início. */
  slowStart: boolean;
  speak(req: SpeakRequest): void;
  pause(): void;
  resume(): void;
  stop(): void;
}

/** chrome.tts, pelo service worker. Os eventos voltam como mensagens `speech-event`, entregues a `onEvent`. */
export function createTtsEngine(onEvent: (id: number, event: SpeechEvent) => void): SpeechEngine {
  const send = (msg: BackgroundMessage) => void browser.runtime.sendMessage(msg);
  browser.runtime.onMessage.addListener((msg: ContentMessage) => {
    if (msg.type === 'speech-event') onEvent(msg.id, msg.event);
  });
  return {
    slowStart: false,
    speak: ({ id, text, rate, volume, voiceName, lang }) => send({ type: 'speak', id, text, rate, volume, voiceName, lang }),
    pause: () => send({ type: 'pause' }),
    resume: () => send({ type: 'resume' }),
    stop: () => send({ type: 'stop' }),
  };
}
