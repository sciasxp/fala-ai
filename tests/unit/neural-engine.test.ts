import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EngineMessage, EngineRequest, SpeechEvent } from '../../lib/messages';
import { createNeuralEngine, DOWNLOAD_STALL_MS, type EngineLink } from '../../lib/neural-engine';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Ligação em memória: guarda os pedidos e deixa o teste falar pelo motor. */
function fakeLink() {
  const sent: EngineRequest[] = [];
  let receive: ((m: EngineMessage) => void) | null = null;
  let ready: { resolve(): void; reject(e: Error): void } | null = null;
  const state = { opens: 0, closes: 0, failSend: null as string | null };
  const link: EngineLink = {
    open(r) {
      state.opens++;
      receive = r;
      return new Promise((resolve, reject) => {
        ready = {
          resolve: () => resolve(async (msg) => {
            if (state.failSend) throw new Error(state.failSend);
            sent.push(msg);
          }),
          reject,
        };
      });
    },
    close() {
      state.closes++;
      ready?.reject(new Error('motor neural descartado'));
    },
  };
  return {
    link, sent, state,
    ready: () => ready!.resolve(),
    failOpen: (why: string) => ready!.reject(new Error(why)),
    emit: (m: DistributiveOmit<EngineMessage, 'from'>) => receive!({ from: 'fala-engine', ...m } as EngineMessage),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const f = fakeLink();
  const events: [number, SpeechEvent][] = [];
  const engine = createNeuralEngine((id, e) => void events.push([id, e]), f.link);
  return { ...f, engine, events };
}

const speak = (id: number) => ({ id, text: `frase ${id}`, rate: 1.2, volume: 0.8, voiceName: 'neural:kt_beatriz', lang: 'pt-BR', next: ['depois'] });

describe('motor natural: fala e controles', () => {
  it('abre a ligação uma vez e manda os pedidos em ordem, com a voz sem o prefixo', async () => {
    const t = setup();
    t.engine.speak(speak(1));
    t.engine.pause();
    t.engine.speak(speak(2));
    t.ready();
    await flush();
    expect(t.state.opens).toBe(1);
    expect(t.sent.map((m) => m.type)).toEqual(['speak', 'pause', 'speak']);
    expect(t.sent[0]).toEqual({ to: 'fala-engine', type: 'speak', id: 1, text: 'frase 1', lang: 'pt-BR', voice: 'kt_beatriz', speed: 1.2, volume: 0.8, next: ['depois'] });
  });

  it('a voz online vai inteira: o Motor a reconhece pelo prefixo', async () => {
    const t = setup();
    const online = 'online:openrouter:google/gemini-3.8-flash-tts#Kore';
    t.engine.speak({ ...speak(1), voiceName: online });
    t.ready();
    await flush();
    expect(t.sent[0]).toMatchObject({ type: 'speak', voice: online });
  });

  it('o custo de uma frase online chega a quem pediu', async () => {
    const f = fakeLink();
    const charges: unknown[] = [];
    createNeuralEngine(() => {}, f.link, (c) => void charges.push(c)).speak(speak(1));
    f.ready();
    await flush();
    const charge = { model: 'microsoft/mai-voice-2.1', chars: 4, seconds: 1, usd: 0.000088, generationId: 'gen-1' };
    f.emit({ type: 'charge', charge });
    expect(charges).toEqual([charge]);
  });

  it('pausa, retomada e parada sem motor aberto não abrem a ligação', async () => {
    const t = setup();
    t.engine.pause();
    t.engine.resume();
    t.engine.stop();
    await flush();
    expect(t.state.opens).toBe(0);
  });

  it('entrega os eventos do motor', async () => {
    const t = setup();
    t.engine.speak(speak(1));
    t.ready();
    await flush();
    t.emit({ type: 'event', id: 1, event: { type: 'start' } });
    expect(t.events).toEqual([[1, { type: 'start' }]]);
  });

  it('ligação que não abre: a frase recebe erro e a próxima tenta outra ligação', async () => {
    const t = setup();
    t.engine.speak(speak(1));
    t.failOpen('o motor neural não carregou');
    await flush();
    expect(t.events).toEqual([[1, { type: 'error', errorMessage: 'o motor neural não carregou' }]]);
    t.engine.speak(speak(2));
    expect(t.state.opens).toBe(2);
  });

  it('pedido que não chega vira erro da frase', async () => {
    const t = setup();
    t.state.failSend = 'offscreen fechado';
    t.engine.speak(speak(1));
    t.ready();
    await flush();
    expect(t.events).toEqual([[1, { type: 'error', errorMessage: 'offscreen fechado' }]]);
  });
});

describe('motor natural: download', () => {
  it('passa o progresso e resolve quando baixou', async () => {
    const t = setup();
    const pcts: number[] = [];
    const done = t.engine.download('kitten', 'pt-BR', (p) => void pcts.push(p));
    t.ready();
    await flush();
    expect(t.sent).toEqual([{ to: 'fala-engine', type: 'download', model: 'kitten', lang: 'pt-BR' }]);
    t.emit({ type: 'progress', pct: 0.5 });
    t.emit({ type: 'downloaded' });
    await expect(done).resolves.toBeUndefined();
    expect(pcts).toEqual([0.5]);
  });

  it('falha do motor rejeita com a mensagem dele', async () => {
    const t = setup();
    const done = t.engine.download('kokoro', 'en-US', () => {});
    t.ready();
    await flush();
    t.emit({ type: 'download-failed', error: 'sem rede' });
    await expect(done).rejects.toThrow('sem rede');
  });

  it('um por vez: o segundo rejeita sem mandar pedido', async () => {
    const t = setup();
    void t.engine.download('kitten', 'pt-BR', () => {});
    await expect(t.engine.download('kokoro', 'pt-BR', () => {})).rejects.toThrow('download em andamento');
    t.ready();
    await flush();
    expect(t.sent).toHaveLength(1);
  });

  it('depois de terminar, outro download pode começar', async () => {
    const t = setup();
    const first = t.engine.download('kitten', 'pt-BR', () => {});
    t.ready();
    await flush();
    t.emit({ type: 'downloaded' });
    await first;
    const second = t.engine.download('kokoro', 'pt-BR', () => {});
    await flush();
    t.emit({ type: 'downloaded' });
    await expect(second).resolves.toBeUndefined();
  });

  it('ligação que não abre rejeita o download', async () => {
    const t = setup();
    const done = t.engine.download('kitten', 'pt-BR', () => {});
    t.failOpen('o motor neural não carregou');
    await expect(done).rejects.toThrow('não carregou');
  });
});

describe('motor natural: download sem notícia do motor', () => {
  afterEach(() => void vi.useRealTimers());

  it('sem mensagem do motor no prazo, rejeita e outro download pode começar', async () => {
    vi.useFakeTimers();
    const t = setup();
    const done = t.engine.download('kitten', 'pt-BR', () => {});
    const caught = done.catch((e: Error) => e);
    t.ready();
    await vi.advanceTimersByTimeAsync(0);
    t.emit({ type: 'progress', pct: 0.08 });
    await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS - 1);
    expect(t.sent).toHaveLength(1); // ainda esperando
    await vi.advanceTimersByTimeAsync(1);
    expect(((await caught) as Error).message).toMatch(/parou/);
    const again = t.engine.download('kitten', 'pt-BR', () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(t.sent).toHaveLength(2);
    t.emit({ type: 'downloaded' });
    await expect(again).resolves.toBeUndefined();
  });

  it('cada progresso adia o prazo', async () => {
    vi.useFakeTimers();
    const t = setup();
    const done = t.engine.download('kitten', 'pt-BR', () => {});
    t.ready();
    for (let i = 1; i <= 4; i++) {
      await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS - 1);
      t.emit({ type: 'progress', pct: i / 4 });
    }
    t.emit({ type: 'downloaded' });
    await expect(done).resolves.toBeUndefined();
  });

  it('o prazo de um download terminado não derruba o seguinte', async () => {
    vi.useFakeTimers();
    const t = setup();
    const first = t.engine.download('kitten', 'pt-BR', () => {});
    t.ready();
    await vi.advanceTimersByTimeAsync(0);
    t.emit({ type: 'downloaded' });
    await first;
    await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS / 2);
    const second = t.engine.download('kokoro', 'pt-BR', () => {});
    let settled = false;
    void second.then(() => (settled = true), () => (settled = true));
    await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS / 2 + 1);
    expect(settled).toBe(false);
    t.emit({ type: 'downloaded' });
    await expect(second).resolves.toBeUndefined();
  });
});

describe('motor natural: descarte', () => {
  it('fecha a ligação, rejeita o download em andamento e a próxima frase abre outra', async () => {
    const t = setup();
    const done = t.engine.download('kitten', 'pt-BR', () => {});
    t.ready();
    await flush();
    t.engine.reset();
    await expect(done).rejects.toThrow('descartado');
    expect(t.state.closes).toBe(1);
    t.engine.speak(speak(1));
    expect(t.state.opens).toBe(2);
  });

  it('durante a abertura: a abertura rejeita e a frase recebe erro', async () => {
    const t = setup();
    t.engine.speak(speak(1));
    t.engine.reset();
    await flush();
    expect(t.events).toEqual([[1, { type: 'error', errorMessage: 'motor neural descartado' }]]);
  });

  it('sem motor aberto, não faz nada', () => {
    const t = setup();
    t.engine.reset();
    expect(t.state.closes).toBe(0);
  });
});
