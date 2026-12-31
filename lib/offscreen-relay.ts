// Caminho até o motor no Chrome: o leitor (página) fala com o background, e o background com o offscreen document,
// onde o motor roda. Cada ponta é uma função, com o barramento de mensagens e o que é do navegador como parâmetros.

import type { BackgroundMessage, ContentMessage, EngineMessage, EngineRequest, OffscreenRequest } from './messages';
import type { EngineLink } from './neural-engine';

export interface Sender {
  tab?: { id?: number };
}

/** O que o relay usa do navegador: `runtime.sendMessage`, `runtime.onMessage` e `tabs.sendMessage`. */
export interface Bus {
  /** Resolve com a resposta do outro lado; rejeita se ninguém recebe. */
  send(msg: unknown): Promise<unknown>;
  /** O ouvinte devolve `true` quando vai responder depois. Devolve a função que o remove. */
  onMessage(listener: (msg: unknown, sender: Sender, respond: (response?: unknown) => void) => boolean | void): () => void;
  /** Do background para o leitor de uma aba. */
  toTab(tabId: number, msg: ContentMessage): Promise<unknown>;
}

/** Leitor: offscreen document pelo background. Os pedidos vão como `engine`, e as mensagens do motor voltam do mesmo jeito. */
export function offscreenLink(bus: Bus): EngineLink {
  let close: (() => void) | null = null;
  return {
    open(receive) {
      const off = bus.onMessage((m) => {
        const msg = m as ContentMessage;
        if (msg?.type === 'engine') receive(msg.msg);
      });
      close = () => {
        off();
        void bus.send({ type: 'engine-reset' } satisfies BackgroundMessage).catch(() => {});
        close = null;
      };
      return Promise.resolve(async (req) => {
        const r = (await bus.send({ type: 'engine', req } satisfies BackgroundMessage)) as { error?: string } | undefined;
        if (r?.error) throw new Error(r.error);
      });
    },
    close: () => close?.(),
  };
}

/**
 * Background: o `ensureOffscreen` do relay, sobre o `getContexts` (`listed`) e o `createDocument` (`create`). O
 * getContexts já lista o documento que ainda carrega, sem ouvinte: com uma abertura em curso, só o fim dela vale.
 */
export function offscreenOpener(listed: () => Promise<boolean>, create: () => Promise<void>): () => Promise<void> {
  let opening: Promise<void> | null = null;
  return async () => {
    const open = !opening && (await listed());
    // De novo depois da consulta: outro pedido pode ter começado a abrir enquanto ela estava pendente.
    if (open && !opening) return;
    opening ??= create()
      .catch((e: unknown) => {
        // O getContexts do Zigzag 1.0.0 pode não listar o offscreen aberto: se o navegador diz que já há um, ele serve.
        if (!/single offscreen/i.test(String((e as Error)?.message ?? e))) throw e;
      })
      .finally(() => (opening = null));
    await opening;
  };
}

/**
 * Background: leva os pedidos do leitor ao offscreen (abrindo-o se preciso) e as mensagens do motor de volta à aba.
 * `drop` manda o offscreen esquecer a reprodução de uma aba; `trace` só responde no e2e.
 */
export function relayInBackground(bus: Bus, ensureOffscreen: () => Promise<void>) {
  const toOffscreen = (msg: OffscreenRequest) => bus.send(msg);
  const drop = (tabId: number) => void toOffscreen({ target: 'offscreen', type: 'drop', tabId }).catch(() => {});

  bus.onMessage((m, sender, respond) => {
    const msg = m as BackgroundMessage;
    const tabId = sender.tab?.id;
    switch (msg?.type) {
      case 'engine':
        if (tabId === undefined) return;
        ensureOffscreen()
          .then(() => toOffscreen({ target: 'offscreen', type: 'request', tabId, req: msg.req }))
          .then(() => respond({}), (e: unknown) => respond({ error: String((e as Error)?.message ?? e) }));
        return true; // resposta assíncrona
      case 'engine-reset':
        if (tabId !== undefined) drop(tabId);
        return;
      case 'offscreen-out':
        // A aba fechou ou navegou: o offscreen esquece a reprodução dela.
        bus.toTab(msg.tabId, { type: 'engine', msg: msg.msg }).catch(() => drop(msg.tabId));
        return;
    }
  });

  return { drop, trace: () => toOffscreen({ target: 'offscreen', type: 'trace' }) };
}

/** Offscreen: um motor por aba, criado no primeiro pedido. `trace` é o que responder ao pedido de trace (só no e2e). */
export function serveInOffscreen(
  bus: Bus,
  createEngineHost: (send: (msg: EngineMessage) => void) => (req: EngineRequest) => void,
  trace?: string[],
) {
  const hosts = new Map<number, (req: EngineRequest) => void>();
  bus.onMessage((m, _sender, respond) => {
    const msg = m as OffscreenRequest;
    if (msg?.target !== 'offscreen') return; // os pedidos dos leitores ao background também chegam aqui
    if (msg.type === 'trace') {
      if (trace) respond(trace);
      return;
    }
    if (msg.type === 'drop') {
      hosts.get(msg.tabId)?.({ to: 'fala-engine', type: 'stop' });
      hosts.delete(msg.tabId);
      return;
    }
    let host = hosts.get(msg.tabId);
    if (!host) {
      const tabId = msg.tabId;
      host = createEngineHost((out) => void bus.send({ type: 'offscreen-out', tabId, msg: out } satisfies BackgroundMessage));
      hosts.set(tabId, host);
    }
    host(msg.req);
  });
}
