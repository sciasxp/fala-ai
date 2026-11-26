// Motor de voz natural do lado do leitor: fala, controles, download e descarte. Não sabe onde o motor roda: fala com
// ele por uma ligação (`EngineLink`), que no Chrome passa pelo offscreen document e no Zigzag por um iframe.

import type { EngineMessage, EngineRequest, SpeechEvent } from './messages';
import { NEURAL_PREFIX, type ModelId } from './neural/catalog';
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

export interface NeuralEngine extends SpeechEngine {
  /** Baixa o modelo e as vozes dele; `onProgress` recebe a fração baixada (0 a 1). Um por vez: o segundo rejeita. */
  download(model: ModelId, lang: string, onProgress: (pct: number) => void): Promise<void>;
  /** Descarta o motor depois de uma falha; o próximo uso abre outro. */
  reset(): void;
}

export function createNeuralEngine(onEvent: (id: number, event: SpeechEvent) => void, link: EngineLink): NeuralEngine {
  let frame: Promise<Send> | null = null;
  /** Download em andamento. */
  let pending: { resolve(): void; reject(e: Error): void; onProgress(pct: number): void } | null = null;

  const failPending = (why: string) => {
    pending?.reject(new Error(why));
    pending = null;
  };
  const receive = (m: EngineMessage) => {
    if (m.type === 'event') onEvent(m.id, m.event);
    else if (m.type === 'progress') pending?.onProgress(m.pct);
    else if (m.type === 'downloaded') {
      pending?.resolve();
      pending = null;
    } else if (m.type === 'download-failed') failPending(m.error);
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
      const msg: EngineRequest = {
        to: 'fala-engine', type: 'speak', id, text, lang, voice: voiceName.slice(NEURAL_PREFIX.length), speed: rate, volume, next, paragraphEnd,
      };
      post(msg, (e) => onEvent(id, { type: 'error', errorMessage: e.message }));
    },
    pause: () => control('pause'),
    resume: () => control('resume'),
    stop: () => control('stop'),
    reset() {
      if (!frame) return;
      frame = null;
      link.close();
      failPending('motor neural descartado');
    },
    download(model, lang, onProgress) {
      if (pending) return Promise.reject(new Error('já há um download em andamento'));
      return new Promise<void>((resolve, reject) => {
        pending = { resolve, reject, onProgress };
        post({ to: 'fala-engine', type: 'download', model, lang }, (e) => {
          pending = null;
          reject(e);
        });
      });
    },
  };
}
