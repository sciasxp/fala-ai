// Ligações reais com o motor de voz natural: o offscreen document pelo background ou um iframe
// `engine.html` por aba. O background diz qual vale (hasOffscreen em background/index.ts).

import { browser } from 'wxt/browser';
import { browserBus } from './browser-bus';
import { macLink } from './mac-speech';
import type { BackgroundMessage, EngineFrameRequest, EngineMessage } from './messages';
import type { EngineLink, Send } from './neural-engine';
import { offscreenLink } from './offscreen-relay';
import { playInPage } from './page-playback';

/** Se a página do motor não avisar que carregou nesse prazo, ela foi bloqueada (CSP da página) ou não abriu. */
const FRAME_TIMEOUT_MS = 15_000;

/** Pergunta ao background uma vez e usa a ligação que ele indicar. */
export function browserLink(): EngineLink {
  let kind: Promise<EngineLink> | null = null;
  let current: EngineLink | null = null;
  return {
    async open(receive) {
      kind ??= browser.runtime.sendMessage({ type: 'engine-kind' } satisfies BackgroundMessage).then(
        (k) => (k === 'offscreen' ? offscreenLink(browserBus) : pageLink()),
        () => pageLink(),
      );
      current = await kind;
      return current.open(receive);
    },
    close: () => current?.close(),
  };
}

/** As vozes do Mac no Safari: o app sintetiza, pelo background e já na velocidade pedida, e a página toca. */
export const macPageLink = () => pageLink(macLink((req) => browser.runtime.sendMessage({ type: 'mac-synth', req } satisfies BackgroundMessage)), true);

/**
 * O Motor (o iframe, ou o app no Safari) sintetiza e a página toca. O WebKit só libera o áudio do documento em que a
 * pessoa clicou, e ninguém clica no iframe, que fica fora da vista: qualquer clique ou tecla na página, o play
 * inclusive, libera o som aqui.
 */
function pageLink(synth: EngineLink = iframeLink(), ownSpeed = false): EngineLink {
  const link = playInPage(synth, ownSpeed);
  for (const type of ['click', 'keydown'] as const) document.addEventListener(type, link.unlock, true);
  return link;
}

/**
 * Iframe `engine.html` na página. A origem do `postMessage` é conferida em vez de `e.source`, que falhou no WebKit.
 */
export function iframeLink(): EngineLink {
  const url = browser.runtime.getURL('/engine.html');
  const origin = new URL(url).origin;
  let close: (() => void) | null = null;
  return {
    open(receive) {
      // O token da chave do OpenRouter vai só para este iframe: um que o site embutir não o recebe (key-gate.ts).
      const token = browser.runtime.sendMessage({ type: 'engine-token' } satisfies BackgroundMessage).then(
        (t) => String(t ?? ''),
        () => '',
      );
      const el = document.createElement('iframe');
      el.src = url;
      el.title = 'Fala Aí';
      el.tabIndex = -1;
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
      return new Promise<Send>((resolve, reject) => {
        const teardown = (why: string) => {
          clearTimeout(timer);
          window.removeEventListener('message', onMessage);
          el.remove();
          close = null;
          reject(new Error(why));
        };
        const timer = setTimeout(() => teardown('o motor neural não carregou'), FRAME_TIMEOUT_MS);
        close = () => teardown('motor neural descartado');
        const onMessage = (e: MessageEvent) => {
          if (e.origin !== origin) return;
          const m = e.data as EngineMessage | undefined;
          if (m?.from !== 'fala-engine') return;
          if (m.type === 'ready') {
            clearTimeout(timer);
            const w = el.contentWindow!;
            // O token vai antes do primeiro pedido: a mesma janela entrega as mensagens na ordem.
            void token.then((t) => {
              if (t) w.postMessage({ to: 'fala-engine', type: 'token', token: t } satisfies EngineFrameRequest, origin);
              resolve((msg) => w.postMessage(msg, origin));
            });
          } else receive(m);
        };
        window.addEventListener('message', onMessage);
        document.documentElement.append(el);
      });
    },
    close: () => close?.(),
  };
}
