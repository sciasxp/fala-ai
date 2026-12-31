import { describe, expect, it } from 'vitest';
import type { EngineMessage, EngineRequest } from '../../lib/messages';
import { offscreenLink, offscreenOpener, relayInBackground, serveInOffscreen, type Bus, type Sender } from '../../lib/offscreen-relay';

type Listener = Parameters<Bus['onMessage']>[0];

const NO_RECEIVER = 'Could not establish connection. Receiving end does not exist.';

/** Entrega como o navegador: cópia da mensagem, primeira resposta vence, rejeita sem receptor. */
function dispatch(listeners: Iterable<Listener>, msg: unknown, sender: Sender): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const all = [...listeners];
    if (!all.length) return reject(new Error(NO_RECEIVER));
    let done = false;
    const respond = (r?: unknown) => {
      if (done) return;
      done = true;
      resolve(r === undefined ? r : structuredClone(r));
    };
    let later = false;
    for (const l of all) if (l(structuredClone(msg), sender, respond) === true) later = true;
    if (!later) respond(undefined);
  });
}

/** Navegador em memória: background e offscreen são contextos da extensão, e cada aba tem a página do leitor. */
function createBrowser() {
  const background = new Set<Listener>();
  const offscreen = new Set<Listener>();
  const pages = new Map<number, Set<Listener>>();
  const toTab: Bus['toTab'] = (tabId, msg) => dispatch(pages.get(tabId) ?? [], msg, {});
  const bus = (own: Set<Listener>, others: Set<Listener>[], sender: Sender): Bus => ({
    send: (msg) => dispatch(others.flatMap((s) => [...s]), msg, sender),
    onMessage(l) {
      own.add(l);
      return () => void own.delete(l);
    },
    toTab,
  });
  return {
    background: bus(background, [offscreen], {}),
    offscreen: bus(offscreen, [background], {}),
    /** A página do leitor da aba: o runtime dela leva ao background e ao offscreen. */
    tab(id: number) {
      const own = pages.get(id) ?? new Set<Listener>();
      pages.set(id, own);
      return bus(own, [background, offscreen], { tab: { id } });
    },
    /** A aba fechou ou navegou: a página some e as mensagens para ela rejeitam. */
    closeTab: (id: number) => void pages.delete(id),
  };
}

type FakeHost = { reqs: EngineRequest[]; emit(m: EngineMessage): void };

const flush = () => new Promise((r) => setTimeout(r, 0));
const speak = (id: number): EngineRequest => ({ to: 'fala-engine', type: 'speak', id, text: `frase ${id}`, lang: 'pt-BR', voice: 'kt_beatriz', speed: 1, volume: 1, next: [] });
const event = (id: number): EngineMessage => ({ from: 'fala-engine', type: 'event', id, event: { type: 'start' } });
const stop: EngineRequest = { to: 'fala-engine', type: 'stop' };

/** O offscreen passa a ouvir, com hosts que só anotam em `hosts` o que receberam. */
function serveFakeHosts(bus: Bus, hosts: FakeHost[], trace?: string[]) {
  serveInOffscreen(
    bus,
    (send) => {
      const host: FakeHost = { reqs: [], emit: send };
      hosts.push(host);
      return (req) => void host.reqs.push(req);
    },
    trace,
  );
}

/** Um leitor aberto na aba, com o que ele recebeu do motor. */
async function openReader(browser: ReturnType<typeof createBrowser>, tabId: number) {
  const received: EngineMessage[] = [];
  const link = offscreenLink(browser.tab(tabId));
  const send = await link.open((m) => void received.push(m));
  return { link, send, received };
}

/** Monta as três pontas. O offscreen só passa a ouvir quando `ensureOffscreen` o abre, como no navegador. */
function setup(opts: { trace?: string[]; ensureFails?: unknown } = {}) {
  const browser = createBrowser();
  const hosts: FakeHost[] = [];
  const state = { ensures: 0, opened: false };
  const ensureOffscreen = async () => {
    state.ensures++;
    if (opts.ensureFails !== undefined) throw opts.ensureFails;
    if (state.opened) return;
    state.opened = true;
    serveFakeHosts(browser.offscreen, hosts, opts.trace);
  };
  const relay = relayInBackground(browser.background, ensureOffscreen);
  const reader = (tabId: number) => openReader(browser, tabId);
  return { browser, hosts, host: (i: number) => hosts[i]!, state, relay, reader };
}

/**
 * Como `setup`, mas com o `offscreenOpener` de verdade sobre um `chrome.offscreen` em memória: o getContexts já lista o
 * documento enquanto ele carrega, ele só ouve quando o teste termina a abertura, e não dá para criar um segundo.
 */
function setupOpening() {
  const browser = createBrowser();
  const hosts: FakeHost[] = [];
  const doc = { listed: false, creates: 0 };
  /** A consulta ao getContexts; o teste a troca para segurar ou falsear a resposta. */
  const contexts = { query: async () => doc.listed };
  let loading: { finish(): void; fail(e: Error): void };
  const createDocument = () => {
    doc.creates++;
    if (doc.listed) return Promise.reject(new Error('Only a single offscreen document may be created.'));
    doc.listed = true;
    return new Promise<void>((resolve, reject) => {
      loading = {
        finish() {
          serveFakeHosts(browser.offscreen, hosts);
          resolve();
        },
        fail(e) {
          doc.listed = false;
          reject(e);
        },
      };
    });
  };
  relayInBackground(browser.background, offscreenOpener(() => contexts.query(), createDocument));
  const reader = (tabId: number) => openReader(browser, tabId);
  return { hosts, doc, contexts, loading: () => loading, reader };
}

describe('relay do offscreen: pedidos do leitor', () => {
  it('abre o offscreen e entrega o pedido ao host da aba, criado uma vez só', async () => {
    const t = setup();
    const a = await t.reader(1);
    await a.send(speak(1));
    await a.send(speak(2));
    expect(t.hosts).toHaveLength(1);
    expect(t.host(0).reqs).toEqual([speak(1), speak(2)]);
  });

  it('cada aba tem o seu host', async () => {
    const t = setup();
    const a = await t.reader(1);
    const b = await t.reader(2);
    await a.send(speak(1));
    await b.send(speak(2));
    expect(t.hosts.map((h) => h.reqs)).toEqual([[speak(1)], [speak(2)]]);
  });

  it('rejeita com a mensagem do erro quando o offscreen não abre, e não cria host', async () => {
    const t = setup({ ensureFails: new Error('o offscreen não abriu') });
    const a = await t.reader(1);
    await expect(a.send(speak(1))).rejects.toThrow('o offscreen não abriu');
    expect(t.hosts).toHaveLength(0);
  });

  it('rejeita também quando o erro não é um Error', async () => {
    const t = setup({ ensureFails: 'sem permissão' });
    const a = await t.reader(1);
    await expect(a.send(speak(1))).rejects.toThrow('sem permissão');
  });

  it('ignora o pedido que não veio de uma aba', async () => {
    const t = setup();
    const reply = await t.browser.offscreen.send({ type: 'engine', req: speak(1) });
    expect(reply).toBeUndefined();
    expect(t.state.ensures).toBe(0);
    expect(t.hosts).toHaveLength(0);
  });

  it('o offscreen não trata o pedido do leitor ao background que chega a ele também', async () => {
    const t = setup();
    const a = await t.reader(1);
    await a.send(speak(1)); // abre o offscreen
    await a.send(speak(2)); // agora este pedido passa pelo ouvinte do offscreen também
    expect(t.hosts).toHaveLength(1);
    expect(t.host(0).reqs).toEqual([speak(1), speak(2)]);
  });
});

// GH-3: um pedido não pode seguir para o offscreen que o getContexts já lista, mas que ainda não ouve.
describe('relay do offscreen: abertura', () => {
  it('o pedido de outra aba que chega com o documento já listado e sem ouvinte espera a abertura', async () => {
    const t = setupOpening();
    const a = await t.reader(1);
    const b = await t.reader(2);
    const first = a.send(speak(1));
    await flush(); // a abertura começou: o documento já é listado
    const both = Promise.all([first, b.send(speak(2))]);
    await flush();
    t.loading().finish();
    await both;
    expect(t.doc.creates).toBe(1);
    expect(t.hosts.map((h) => h.reqs)).toEqual([[speak(1)], [speak(2)]]);
  });

  it.each([true, false])('a abertura que começa durante a consulta pendente de outra aba vale para ela (getContexts: %s)', async (listed) => {
    const t = setupOpening();
    const answers: ((listed: boolean) => void)[] = [];
    t.contexts.query = () => new Promise((r) => void answers.push(r));
    const a = await t.reader(1);
    const b = await t.reader(2);
    const both = Promise.all([a.send(speak(1)), b.send(speak(2))]);
    await flush();
    answers[0]!(false); // a primeira aba começa a abrir
    await flush();
    answers[1]!(listed);
    await flush();
    t.loading().finish();
    await both;
    expect(t.doc.creates).toBe(1);
    expect(t.hosts.map((h) => h.reqs)).toEqual([[speak(1)], [speak(2)]]);
  });

  it('a abertura que falha responde o erro a quem esperava, e o pedido seguinte abre de novo', async () => {
    const t = setupOpening();
    const a = await t.reader(1);
    const b = await t.reader(2);
    const first = a.send(speak(1));
    await flush();
    const both = Promise.allSettled([first, b.send(speak(2))]);
    await flush();
    t.loading().fail(new Error('o offscreen não abriu'));
    expect((await both).map((r) => r.status === 'rejected' && (r.reason as Error).message)).toEqual(['o offscreen não abriu', 'o offscreen não abriu']);

    const third = a.send(speak(3));
    await flush();
    t.loading().finish();
    await third;
    expect(t.doc.creates).toBe(2);
    expect(t.hosts.map((h) => h.reqs)).toEqual([[speak(3)]]);
  });

  it('o documento aberto serve: listado, não se cria outro; fora do getContexts, o erro "single offscreen" não vai ao leitor', async () => {
    const t = setupOpening();
    const a = await t.reader(1);
    const first = a.send(speak(1));
    await flush();
    t.loading().finish();
    await first;

    await a.send(speak(2));
    expect(t.doc.creates).toBe(1);

    t.contexts.query = async () => false; // Zigzag 1.0.0
    await a.send(speak(3));
    expect(t.doc.creates).toBe(2);
    expect(t.hosts.map((h) => h.reqs)).toEqual([[speak(1), speak(2), speak(3)]]);
  });
});

describe('relay do offscreen: eventos do motor', () => {
  it('cada evento volta só para a aba dona do host', async () => {
    const t = setup();
    const a = await t.reader(1);
    const b = await t.reader(2);
    await a.send(speak(1));
    await b.send(speak(2));

    t.host(0).emit(event(1));
    t.host(1).emit(event(2));
    t.host(1).emit({ from: 'fala-engine', type: 'progress', pct: 0.5 });
    await flush();

    expect(a.received).toEqual([event(1)]);
    expect(b.received).toEqual([event(2), { from: 'fala-engine', type: 'progress', pct: 0.5 }]);
  });

  it('o leitor só recebe as mensagens do motor, não as outras do background', async () => {
    const t = setup();
    const a = await t.reader(1);
    await t.browser.background.toTab(1, { type: 'toggle' });
    await t.browser.background.toTab(1, { type: 'engine', msg: event(7) });
    expect(a.received).toEqual([event(7)]);
  });

  it('o evento que não chega mais à aba fechada vira drop: o host para e é esquecido', async () => {
    const t = setup();
    const a = await t.reader(1);
    const b = await t.reader(2);
    await a.send(speak(1));
    await b.send(speak(2));

    t.browser.closeTab(1);
    t.host(0).emit(event(1));
    await flush();
    expect(t.host(0).reqs).toEqual([speak(1), stop]);
    expect(t.host(1).reqs).toEqual([speak(2)]);

    // Se a aba voltar a pedir, nasce um host novo.
    await t.reader(1).then((r) => r.send(speak(3)));
    expect(t.hosts).toHaveLength(3);
    expect(t.host(2).reqs).toEqual([speak(3)]);
  });
});

describe('relay do offscreen: drop', () => {
  it('drop para o host da aba e o esquece; as outras abas seguem', async () => {
    const t = setup();
    const a = await t.reader(1);
    const b = await t.reader(2);
    await a.send(speak(1));
    await b.send(speak(2));

    t.relay.drop(1);
    await flush();
    expect(t.host(0).reqs).toEqual([speak(1), stop]);
    expect(t.host(1).reqs).toEqual([speak(2)]);

    await a.send(speak(3));
    expect(t.hosts).toHaveLength(3);
    expect(t.host(2).reqs).toEqual([speak(3)]);
  });

  it('drop de uma aba sem host não faz nada', async () => {
    const t = setup();
    const a = await t.reader(1);
    await a.send(speak(1));
    t.relay.drop(9);
    await flush();
    expect(t.hosts).toHaveLength(1);
    expect(t.host(0).reqs).toEqual([speak(1)]);
  });

  it('drop sem offscreen aberto não lança nem rejeita', async () => {
    const t = setup();
    expect(() => t.relay.drop(1)).not.toThrow();
    await flush();
  });

  it('fechar a ligação do leitor faz o offscreen largar a reprodução da aba', async () => {
    const t = setup();
    const a = await t.reader(1);
    await a.send(speak(1));
    a.link.close();
    await flush();
    expect(t.host(0).reqs).toEqual([speak(1), stop]);
  });
});

describe('relay do offscreen: ligação do leitor', () => {
  it('depois de fechar, o leitor não recebe mais nada', async () => {
    const t = setup();
    const a = await t.reader(1);
    a.link.close();
    await expect(t.browser.background.toTab(1, { type: 'engine', msg: event(1) })).rejects.toThrow(NO_RECEIVER);
    expect(a.received).toEqual([]);
  });

  it('fechar uma ligação já fechada não manda um segundo reset', async () => {
    const t = setup();
    const a = await t.reader(1);
    await a.send(speak(1));
    a.link.close();
    await flush();
    a.link.close();
    await flush();
    expect(t.host(0).reqs).toEqual([speak(1), stop]);
  });
});

describe('relay do offscreen: trace do e2e', () => {
  it('o offscreen responde com o trace quando ele é passado', async () => {
    const t = setup({ trace: ['10 abriu'] });
    const a = await t.reader(1);
    await a.send(speak(1));
    expect(await t.relay.trace()).toEqual(['10 abriu']);
  });

  it('sem trace, não responde', async () => {
    const t = setup();
    const a = await t.reader(1);
    await a.send(speak(1));
    expect(await t.relay.trace()).toBeUndefined();
  });

  it('sem offscreen aberto, o trace rejeita (o background decide o que mostrar)', async () => {
    const t = setup();
    await expect(t.relay.trace()).rejects.toThrow(NO_RECEIVER);
  });
});
