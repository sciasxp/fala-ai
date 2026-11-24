// Motores de fala do leitor: o do sistema (chrome.tts, pelo service worker) e o neural (Kokoro, no offscreen document
// no Chrome ou num iframe da extensão no Zigzag). Os dois falam uma frase por vez e devolvem eventos `start`, `word`,
// `end` e `error` com o `id` dela.

import { browser } from 'wxt/browser';
import type { BackgroundMessage, ContentMessage, EngineMessage, EngineRequest, SpeechEvent } from './messages';
import { NEURAL_PREFIX, type ModelId } from './neural/catalog';

export interface SpeakRequest {
  id: number;
  text: string;
  rate: number;
  volume: number;
  voiceName: string;
  lang: string;
  /** As próximas frases, para o motor neural sintetizar antes da hora. O do sistema ignora. */
  next: string[];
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

/** Se a página do motor não avisar que carregou nesse prazo, ela foi bloqueada (CSP da página) ou não abriu. */
const FRAME_TIMEOUT_MS = 15_000;

export interface NeuralEngine extends SpeechEngine {
  /** Baixa o modelo e as vozes dele; `onProgress` recebe a fração baixada (0 a 1). */
  download(model: ModelId, lang: string, onProgress: (pct: number) => void): Promise<void>;
  /** Descarta o motor depois de uma falha (o iframe e os workers, ou a reprodução da aba no offscreen); o próximo uso abre outro. */
  reset(): void;
}

/** Entrega um pedido ao motor; rejeita se ele não chegar. */
type Send = (msg: EngineRequest) => void | Promise<void>;

/**
 * Kokoro fora da vista: no offscreen document no Chrome (o background leva as mensagens) ou num iframe
 * `engine.html` por aba no Zigzag. No iframe, a origem do `postMessage` é conferida em vez de `e.source`, que falhou
 * no WebKit.
 */
export function createNeuralEngine(onEvent: (id: number, event: SpeechEvent) => void): NeuralEngine {
  const url = browser.runtime.getURL('/engine.html');
  const origin = new URL(url).origin;
  let kind: Promise<'offscreen' | 'iframe'> | null = null;
  let frame: Promise<Send> | null = null;
  /** Descarta o motor atual; quem ainda espera por ele recebe o erro `why`. */
  let teardown: ((why: string) => void) | null = null;
  /** Download em andamento: um por vez (o leitor não pede outro antes de este terminar). */
  let pending: { resolve(): void; reject(e: Error): void; onProgress(pct: number): void } | null = null;

  const failPending = (why: string) => {
    pending?.reject(new Error(why));
    pending = null;
  };
  /** Mensagens do motor, venham do iframe ou do offscreen. */
  const receive = (m: EngineMessage) => {
    if (m.type === 'event') onEvent(m.id, m.event);
    else if (m.type === 'progress') pending?.onProgress(m.pct);
    else if (m.type === 'downloaded') {
      pending?.resolve();
      pending = null;
    } else if (m.type === 'download-failed') failPending(m.error);
  };

  const openFrame = (): Promise<Send> => {
    const el = document.createElement('iframe');
    el.src = url;
    el.title = 'Fala Aí';
    el.tabIndex = -1;
    // Sem isto o iframe (outra origem) não herda o clique que a pessoa já deu na página, e o Chrome não deixa o
    // AudioContext dele tocar.
    el.allow = 'autoplay';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
    return new Promise<Send>((resolve, reject) => {
      const timer = setTimeout(() => teardown?.('o motor neural não carregou'), FRAME_TIMEOUT_MS);
      teardown = (why) => {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        el.remove();
        frame = null; // a próxima frase tenta de novo, com outro iframe
        teardown = null;
        failPending(why);
        reject(new Error(why));
      };
      const onMessage = (e: MessageEvent) => {
        if (e.origin !== origin) return;
        const m = e.data as EngineMessage | undefined;
        if (m?.from !== 'fala-engine') return;
        if (m.type === 'ready') {
          clearTimeout(timer);
          const w = el.contentWindow!;
          resolve((msg) => w.postMessage(msg, origin));
        } else receive(m);
      };
      window.addEventListener('message', onMessage);
      document.documentElement.append(el);
    });
  };

  const openOffscreen = (): Promise<Send> => {
    const onRuntime = (msg: ContentMessage) => {
      if (msg?.type === 'engine') receive(msg.msg);
    };
    browser.runtime.onMessage.addListener(onRuntime);
    teardown = (why) => {
      browser.runtime.onMessage.removeListener(onRuntime);
      void browser.runtime.sendMessage({ type: 'engine-reset' } satisfies BackgroundMessage).catch(() => {});
      frame = null;
      teardown = null;
      failPending(why);
    };
    return Promise.resolve(async (req) => {
      const r = (await browser.runtime.sendMessage({ type: 'engine', req } satisfies BackgroundMessage)) as { error?: string } | undefined;
      if (r?.error) throw new Error(r.error);
    });
  };

  const open = async (): Promise<Send> => {
    kind ??= browser.runtime.sendMessage({ type: 'engine-kind' } satisfies BackgroundMessage).then(
      (k) => (k === 'offscreen' ? 'offscreen' : 'iframe'),
      () => 'iframe' as const,
    );
    return (await kind) === 'offscreen' ? openOffscreen() : openFrame();
  };

  // As mensagens saem em ordem: cada uma espera a mesma promessa do motor.
  const post = (msg: EngineRequest, onFail: (e: Error) => void = () => {}) =>
    void (frame ??= open()).then((send) => send(msg)).catch(onFail);
  const control = (type: 'pause' | 'resume' | 'stop') => {
    if (frame) post({ to: 'fala-engine', type });
  };

  return {
    slowStart: true,
    speak({ id, text, rate, volume, voiceName, lang, next }) {
      const msg: EngineRequest = {
        to: 'fala-engine', type: 'speak', id, text, lang, voice: voiceName.slice(NEURAL_PREFIX.length), speed: rate, volume, next,
      };
      post(msg, (e) => onEvent(id, { type: 'error', errorMessage: e.message }));
    },
    pause: () => control('pause'),
    resume: () => control('resume'),
    stop: () => control('stop'),
    reset: () => teardown?.('motor neural descartado'),
    download(model, lang, onProgress) {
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
