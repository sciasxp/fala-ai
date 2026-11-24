// Reprodução do motor neural com um AudioContext de mentira: o relógio é avançado à mão, sem áudio de verdade.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpeechEvent } from '../../lib/messages';
import { AUTOPLAY_BLOCKED, createPlayback, type SpeakArgs } from '../../entrypoints/engine/playback';

class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connect() {}
  disconnect() {}
  start(at: number) {
    this.startedAt = at;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeContext {
  static last: FakeContext;
  /** Simula o autoplay do Chrome sem gesto na página: o contexto nasce suspenso e o resume não o liga. */
  static blocked = false;
  currentTime = 0;
  state = FakeContext.blocked ? 'suspended' : 'running';
  destination = {};
  gain = { gain: { value: 1 } };
  sources: FakeSource[] = [];
  constructor() {
    FakeContext.last = this;
  }
  createGain() {
    return Object.assign(this.gain, { connect() {} });
  }
  createBuffer(_channels: number, length: number, rate: number) {
    return { duration: length / rate, getChannelData: () => new Float32Array(length) };
  }
  createBufferSource() {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  resume() {
    if (FakeContext.blocked) return new Promise<void>(() => {}); // como no Chrome: fica pendente até um gesto
    this.state = 'running';
    return Promise.resolve();
  }
  async suspend() {
    this.state = 'suspended';
  }
}

/** Um trecho de `seconds` s de áudio com uma palavra no começo e outra no meio. */
const chunk = (seconds: number) => ({
  audio: new Float32Array(seconds * 24000),
  sampleRate: 24000,
  events: [0, seconds / 2].map((at, i) => ({ at, event: { type: 'word', charIndex: i * 4, length: 3 } as SpeechEvent })),
});

const args = (over: Partial<SpeakArgs> = {}): SpeakArgs => ({
  id: 1, text: 'Olá, mundo.', lang: 'pt-BR', voice: 'pf_dora', speed: 1, volume: 1, next: [], ...over,
});

describe('reprodução do motor neural', () => {
  const synth = vi.fn(async (_text: string, _lang: string, _voice: string, _speed: number) => [chunk(2)]);
  let events: [number, SpeechEvent][];
  let play: ReturnType<typeof createPlayback>;
  const ctx = () => FakeContext.last;
  const types = () => events.map(([, e]) => e.type);
  /** Deixa as promessas da síntese correrem e agenda o áudio. */
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const tick = (to: number) => {
    ctx().currentTime = to;
    return vi.advanceTimersByTimeAsync(20);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', FakeContext);
    FakeContext.blocked = false;
    synth.mockReset();
    synth.mockImplementation(async () => [chunk(2)]);
    events = [];
    play = createPlayback(synth, (id, e) => events.push([id, e]));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('emite start, as palavras no instante delas e o end quando o áudio acaba', async () => {
    play.speak(args({ volume: 0.4 }));
    await settle();
    expect(ctx().gain.gain.value).toBe(0.4);
    expect(ctx().sources[0]!.startedAt).toBeCloseTo(0.05);
    expect(events).toEqual([]); // nada antes de o som começar

    await tick(0.06);
    expect(types()).toEqual(['start', 'word']);
    await tick(1.0);
    expect(types()).toEqual(['start', 'word']); // a segunda palavra é em 1,05 s
    await tick(1.1);
    expect(events.map(([, e]) => e.charIndex)).toEqual([undefined, 0, 4]);

    ctx().sources[0]!.onended!();
    expect(types()).toEqual(['start', 'word', 'word', 'end']);
    expect(new Set(events.map(([id]) => id))).toEqual(new Set([1]));
  });

  it('trechos de uma frase longa tocam em sequência, com as palavras deslocadas', async () => {
    synth.mockResolvedValueOnce([chunk(2), chunk(1)]);
    play.speak(args());
    await settle();
    expect(ctx().sources.map((s) => s.startedAt)).toEqual([expect.closeTo(0.05), expect.closeTo(2.05)]);
    await tick(10);
    expect(types().filter((t) => t === 'word')).toHaveLength(4);
    expect(types()).not.toContain('end'); // o fim vem do último trecho
    ctx().sources[1]!.onended!();
    expect(types().at(-1)).toBe('end');
  });

  it('uma frase nova ou o stop param o que tocava e calam os eventos antigos', async () => {
    play.speak(args());
    await settle();
    const first = ctx().sources[0]!;
    play.speak(args({ id: 2, text: 'Outra.' }));
    expect(first.stopped).toBe(true);
    first.onended?.(); // um fim tardio da frase antiga não conta
    await settle();
    await tick(5);
    expect(events.every(([id]) => id === 2)).toBe(true);

    play.stop();
    expect(ctx().sources[1]!.stopped).toBe(true);
    const n = events.length;
    await tick(10);
    expect(events).toHaveLength(n);
  });

  it('uma fala trocada durante a síntese descarta o resultado antigo', async () => {
    let release!: (c: ReturnType<typeof chunk>[]) => void;
    synth.mockImplementationOnce(() => new Promise((r) => (release = r)));
    play.speak(args());
    play.speak(args({ id: 2, text: 'Outra.' }));
    await settle();
    release([chunk(1)]);
    await settle();
    expect(ctx().sources).toHaveLength(1); // só a segunda tocou
  });

  it('antecipa as próximas frases e reaproveita o que já está pronto', async () => {
    play.speak(args({ text: 'A.', next: ['B.', 'C.'] }));
    await settle();
    expect(synth.mock.calls.map((c) => c[0])).toEqual(['A.', 'B.', 'C.']);
    play.speak(args({ id: 2, text: 'B.', next: ['C.', 'D.'] }));
    await settle();
    expect(synth.mock.calls.map((c) => c[0])).toEqual(['A.', 'B.', 'C.', 'D.']); // só a D é nova
  });

  it('trocar a velocidade ressintetiza, mesmo com a frase antecipada', async () => {
    play.speak(args({ text: 'A.', next: ['B.'] }));
    await settle();
    play.speak(args({ id: 2, text: 'A.', next: ['B.'], speed: 1.5 }));
    await settle();
    expect(synth.mock.calls.map((c) => [c[0], c[3]])).toEqual([['A.', 1], ['B.', 1], ['A.', 1.5], ['B.', 1.5]]);
  });

  it('erro de síntese vira evento error e não fica guardado', async () => {
    synth.mockRejectedValueOnce(new Error('sem modelo'));
    play.speak(args());
    await settle();
    expect(events).toEqual([[1, { type: 'error', errorMessage: 'sem modelo' }]]);
    play.speak(args({ id: 2 })); // mesma frase: tenta de novo
    await settle();
    expect(synth).toHaveBeenCalledTimes(2);
    expect(ctx().sources).toHaveLength(1);
  });

  it('frase antecipada que falhou é sintetizada de novo na vez dela', async () => {
    synth.mockResolvedValueOnce([chunk(1)]).mockRejectedValueOnce(new Error('falhou'));
    play.speak(args({ text: 'A.', next: ['B.'] }));
    await settle();
    expect(events).toEqual([]); // o erro da antecipada não aparece
    play.speak(args({ id: 2, text: 'B.' }));
    await settle();
    expect(events).toEqual([]);
    expect(synth.mock.calls.map((c) => c[0])).toEqual(['A.', 'B.', 'B.']);
    expect(ctx().sources).toHaveLength(2);
  });

  it('pausa suspende o relógio; retomar ou falar de novo o religa', async () => {
    play.speak(args());
    await settle();
    play.pause();
    expect(ctx().state).toBe('suspended');
    play.resume();
    expect(ctx().state).toBe('running');
    play.pause();
    play.speak(args({ id: 2, text: 'Outra.' }));
    expect(ctx().state).toBe('running');
  });

  it('áudio bloqueado pelo navegador vira erro, em vez de a frase esperar para sempre', async () => {
    FakeContext.blocked = true;
    play.speak(args());
    await settle();
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(events).toEqual([[1, { type: 'error', errorMessage: AUTOPLAY_BLOCKED }]]);
    expect(ctx().sources).toEqual([]);
  });

  it('contexto suspenso por uma pausa do leitor não conta como bloqueio', async () => {
    let release!: (c: ReturnType<typeof chunk>[]) => void;
    synth.mockImplementationOnce(() => new Promise((r) => (release = r)));
    play.speak(args());
    play.pause(); // pausou enquanto a frase sintetizava
    release([chunk(1)]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(events).toEqual([]);
    expect(ctx().sources).toHaveLength(1); // agendada, à espera do play
    play.resume();
    await tick(0.1);
    expect(types()).toEqual(['start', 'word']);
  });

  it('frase sem nada para falar termina na hora', async () => {
    synth.mockResolvedValueOnce([]);
    play.speak(args());
    await settle();
    expect(types()).toEqual(['start', 'end']);
  });
});
