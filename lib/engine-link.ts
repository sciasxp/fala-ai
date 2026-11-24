// Ligações reais com o motor de voz natural: o offscreen document pelo background (Chrome) ou um iframe
// `engine.html` por aba (Zigzag). O background diz qual vale.

import { browser } from 'wxt/browser';
import type { BackgroundMessage, ContentMessage, EngineMessage } from './messages';
import type { EngineLink, Send } from './neural-engine';

/** Se a página do motor não avisar que carregou nesse prazo, ela foi bloqueada (CSP da página) ou não abriu. */
const FRAME_TIMEOUT_MS = 15_000;

/** Pergunta ao background uma vez e usa a ligação que ele indicar. */
export function browserLink(): EngineLink {
  let kind: Promise<EngineLink> | null = null;
  let current: EngineLink | null = null;
  return {
    async open(receive) {
      kind ??= browser.runtime.sendMessage({ type: 'engine-kind' } satisfies BackgroundMessage).then(
        (k) => (k === 'offscreen' ? offscreenLink() : iframeLink()),
        () => iframeLink(),
      );
      current = await kind;
      return current.open(receive);
    },
    close: () => current?.close(),
  };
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
            resolve((msg) => w.postMessage(msg, origin));
          } else receive(m);
        };
        window.addEventListener('message', onMessage);
        document.documentElement.append(el);
      });
    },
    close: () => close?.(),
  };
}

/** Offscreen document: o background leva os pedidos e devolve as mensagens do motor como `engine`. */
export function offscreenLink(): EngineLink {
  let close: (() => void) | null = null;
  return {
    open(receive) {
      const onRuntime = (msg: ContentMessage) => {
        if (msg?.type === 'engine') receive(msg.msg);
      };
      browser.runtime.onMessage.addListener(onRuntime);
      close = () => {
        browser.runtime.onMessage.removeListener(onRuntime);
        void browser.runtime.sendMessage({ type: 'engine-reset' } satisfies BackgroundMessage).catch(() => {});
        close = null;
      };
      return Promise.resolve(async (req) => {
        const r = (await browser.runtime.sendMessage({ type: 'engine', req } satisfies BackgroundMessage)) as { error?: string } | undefined;
        if (r?.error) throw new Error(r.error);
      });
    },
    close: () => close?.(),
  };
}
