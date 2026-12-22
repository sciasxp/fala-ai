// Motor de voz natural do lado do leitor: fala, controles, download e descarte. Não sabe onde o motor roda: fala com
// ele por uma ligação (`EngineLink`), que passa pelo offscreen document ou por um iframe.

import type { EngineMessage, EngineRequest, SpeechEvent } from './messages';
import type { OnlineCharge } from './online/spend';
import { isNeuralVoice, NEURAL_PREFIX, type ModelId } from './neural/catalog';
import type { SpeechEngine } from './speech-engine';

/** Entrega um pedido ao motor; rejeita se ele não chegar. */
export type Send = (msg: EngineRequest) => void | Promise<void>;

/** Ligação com o motor (o `createEngineHost`, onde quer que ele rode). */
export interface EngineLink {
  /** Abre a ligação e resolve quando o motor está pronto; rejeita se ele não abrir. */
  open(receive: (m: EngineMessage) => void): Promise<Send>;
  /** Fecha a ligação aberta ou em abertura (a abertura pendente rejeita). O próximo `open` começa outra. */
  close(): void;
}

/**
 * Sem mensagem do motor por este tempo, o download falha: o motor sumiu (offscreen fechado ou caído) e nada mais
 * chegaria. Cobre também a abertura da sessão depois dos 100%, que não manda progresso.
 */
export const DOWNLOAD_STALL_MS = 30_000;

export interface NeuralEngine extends SpeechEngine {
  /**
   * Baixa o modelo e as vozes dele; `onProgress` recebe a fração baixada (0 a 1). Um por vez: o segundo rejeita.
   * Rejeita se o motor ficar `DOWNLOAD_STALL_MS` sem mandar notícia.
   */
  download(model: ModelId, lang: string, onProgress: (pct: number) => void): Promise<void>;
  /** Abre o motor antes do primeiro pedido, para o clique que baixa a voz já liberar o áudio (Safari: iframeLink). */
  warm(): void;
  /** Descarta o motor depois de uma falha; o próximo uso abre outro. */
  reset(): void;
}

/** `onCharge`: uma frase lida por voz online custou isto (estimado pelo Motor). */
export function createNeuralEngine(
  onEvent: (id: number, event: SpeechEvent) => void,
  link: EngineLink,
  onCharge: (charge: OnlineCharge) => void = () => {},
): NeuralEngine {
  let frame: Promise<Send> | null = null;
  /** Download em andamento. */
  let pending: { resolve(): void; reject(e: Error): void; onProgress(pct: number): void } | null = null;
  let stall: ReturnType<typeof setTimeout> | undefined;

  const settle = () => {
    clearTimeout(stall);
    const p = pending;
    pending = null;
    return p;
  };
  const failPending = (why: string) => settle()?.reject(new Error(why));
  const awaitNews = () => {
    clearTimeout(stall);
    stall = setTimeout(() => failPending('o download da voz natural parou'), DOWNLOAD_STALL_MS);
  };
  const receive = (m: EngineMessage) => {
    if (m.type === 'event') onEvent(m.id, m.event);
    else if (m.type === 'progress') {
      if (pending) awaitNews();
      pending?.onProgress(m.pct);
    } else if (m.type === 'downloaded') settle()?.resolve();
    else if (m.type === 'download-failed') failPending(m.error);
    else if (m.type === 'charge') onCharge(m.charge);
  };
  const open = () => {
    const opening: Promise<Send> = link.open(receive).catch((e: Error) => {
      if (frame === opening) frame = null; // a próxima frase tenta de novo, com outra ligação
      failPending(e.message);
      throw e;
    });
    return opening;
  };

  // As mensagens saem em ordem: cada uma espera a mesma promessa do motor.
  const post = (msg: EngineRequest, onFail: (e: Error) => void = () => {}) =>
    void (frame ??= open()).then((send) => send(msg)).catch(onFail);
  const control = (type: 'pause' | 'resume' | 'stop') => {
    if (frame) post({ to: 'fala-engine', type });
  };

  return {
    slowStart: true,
    speak({ id, text, rate, volume, voiceName, lang, next, paragraphEnd }) {
      // A voz natural vai sem o `neural:` (`pf_dora`); a online, inteira (o Motor a reconhece pelo `online:`).
      const voice = isNeuralVoice(voiceName) ? voiceName.slice(NEURAL_PREFIX.length) : voiceName;
      const msg: EngineRequest = { to: 'fala-engine', type: 'speak', id, text, lang, voice, speed: rate, volume, next, paragraphEnd };
      post(msg, (e) => onEvent(id, { type: 'error', errorMessage: e.message }));
    },
    pause: () => control('pause'),
    resume: () => control('resume'),
    stop: () => control('stop'),
    warm: () => void (frame ??= open()).catch(() => {}),
    reset() {
      if (!frame) return;
      frame = null;
      link.close();
      failPending('motor neural descartado');
    },
    download(model, lang, onProgress) {
      if (pending) return Promise.reject(new Error('já há um download em andamento'));
      return new Promise<void>((resolve, reject) => {
        const mine = { resolve, reject, onProgress };
        pending = mine;
        awaitNews();
        post({ to: 'fala-engine', type: 'download', model, lang }, (e) => {
          if (pending === mine) settle();
          reject(e);
        });
      });
    },
  };
}
