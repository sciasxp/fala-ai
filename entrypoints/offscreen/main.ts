// Motor neural no offscreen document (só no Chrome): toca sem gesto na página, o que o iframe não faz no Chrome, e
// um só motor serve todas as abas. Cada aba tem a sua reprodução; o background leva os pedidos e devolve os eventos.
import { browser } from 'wxt/browser';
import type { BackgroundMessage, EngineRequest, OffscreenRequest } from '@/lib/messages';
import { createEngineHost, trace } from '../engine/core';

const hosts = new Map<number, (m: EngineRequest) => void>();

browser.runtime.onMessage.addListener((m: OffscreenRequest, _sender, sendResponse) => {
  if (m?.target !== 'offscreen') return; // os pedidos dos leitores ao background também chegam aqui
  if (m.type === 'trace') {
    if (import.meta.env.MODE === 'e2e') sendResponse(trace);
    return;
  }
  if (m.type === 'drop') {
    hosts.get(m.tabId)?.({ to: 'fala-engine', type: 'stop' });
    hosts.delete(m.tabId);
    return;
  }
  let host = hosts.get(m.tabId);
  if (!host) {
    const tabId = m.tabId;
    host = createEngineHost((msg) => void browser.runtime.sendMessage({ type: 'offscreen-out', tabId, msg } satisfies BackgroundMessage));
    hosts.set(tabId, host);
  }
  host(m.req);
});
