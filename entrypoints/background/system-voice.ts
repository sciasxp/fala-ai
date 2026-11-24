// Voz do sistema: o chrome.tts, um só para o navegador inteiro, servindo os leitores das abas. Sabe qual aba é a
// dona da fala e contorna a fila do Chromium depois de uma pausa.

import type { browser } from 'wxt/browser';
import type { BackgroundMessage, ContentMessage, SpeechEvent, VoiceInfo } from '@/lib/messages';

/** O que a Voz do sistema usa do `chrome.tts`. */
export interface Tts {
  speak(
    text: string,
    options: { voiceName?: string; lang?: string; rate: number; volume: number; enqueue: boolean; onEvent(e: SpeechEvent): void },
  ): void;
  pause(): void;
  resume(): void;
  stop(): void;
  getVoices(): Promise<VoiceInfo[]>;
}

export type SpeakMessage = Omit<Extract<BackgroundMessage, { type: 'speak' }>, 'type'>;

export interface SystemVoice {
  /** No macOS a lista chega vazia logo após o service worker iniciar (as vozes carregam depois): espera até 3 s. */
  voices(): Promise<VoiceInfo[]>;
  /**
   * Fala a frase pela aba, que passa a ser a dona da fala. Os eventos voltam para ela como `speech-event`; a aba que
   * perde a voz recebe `interrupted` com o id da frase dela.
   */
  speak(tabId: number, req: SpeakMessage): void;
  /** Pausar, retomar e parar só valem para a aba dona da fala: os de outra aba atingiriam a fala dela. */
  pause(tabId: number): void;
  resume(tabId: number): void;
  stop(tabId: number): void;
  /** A aba fechou ou navegou: se a fala era dela, para. */
  tabGone(tabId: number): void;
}

const VOICES_WAIT_MS = 3000;

export function createSystemVoice({ tts, toTab }: {
  tts: Tts;
  toTab(tabId: number, msg: ContentMessage): Promise<unknown>;
}): SystemVoice {
  /** Aba que falou por último. */
  let owner: number | null = null;
  /** O Chromium continua pausado ao receber uma fala nova e só a põe na fila: depois de uma pausa, para antes. */
  let paused = false;

  function tabGone(tabId: number) {
    if (tabId !== owner) return;
    tts.stop();
    owner = null;
  }

  return {
    async voices() {
      const end = Date.now() + VOICES_WAIT_MS;
      let voices = await tts.getVoices();
      while (!voices.length && Date.now() < end) {
        await new Promise((r) => setTimeout(r, 100));
        voices = await tts.getVoices();
      }
      return voices;
    },
    speak(tabId, { id, text, rate, volume, voiceName, lang }) {
      owner = tabId;
      if (paused) tts.stop();
      paused = false;
      tts.speak(text, {
        voiceName: voiceName || undefined,
        lang: voiceName ? undefined : lang,
        rate,
        volume,
        enqueue: false,
        onEvent: (event) => void toTab(tabId, { type: 'speech-event', id, event }).catch(() => tabGone(tabId)),
      });
    },
    pause(tabId) {
      if (tabId !== owner) return;
      tts.pause();
      paused = true;
    },
    resume(tabId) {
      if (tabId !== owner) return;
      tts.resume();
      paused = false;
    },
    stop(tabId) {
      if (tabId !== owner) return;
      tts.stop();
      paused = false;
      owner = null;
    },
    tabGone,
  };
}

/** O `chrome.tts` real como `Tts`. */
export function chromeTts(api: typeof browser.tts): Tts {
  return {
    speak: (text, { onEvent, ...options }) =>
      void api.speak(text, {
        ...options,
        onEvent: (e) => onEvent({ type: e.type, charIndex: e.charIndex, length: e.length, errorMessage: e.errorMessage }),
      }),
    pause: () => api.pause(),
    resume: () => api.resume(),
    stop: () => api.stop(),
    async getVoices() {
      return (await api.getVoices()).map((v) => ({
        voiceName: v.voiceName ?? '',
        lang: v.lang ?? '',
        remote: v.remote ?? false,
        eventTypes: (v.eventTypes ?? []) as string[],
      }));
    },
  };
}
