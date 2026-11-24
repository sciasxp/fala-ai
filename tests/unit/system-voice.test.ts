import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSystemVoice, type SpeakMessage, type Tts } from '../../entrypoints/background/system-voice';
import type { ContentMessage, SpeechEvent, VoiceInfo } from '../../lib/messages';
import { createNarration, type Narration } from '../../lib/narration';
import type { SpeechEngine } from '../../lib/speech-engine';

type Utterance = { text: string; onEvent(e: SpeechEvent): void };

const VOICE: VoiceInfo = { voiceName: 'Luciana', lang: 'pt-BR', remote: false, eventTypes: ['start', 'word', 'end'] };

/**
 * tts falso, como o do Chromium: uma fala por vez para o navegador inteiro. A fala nova interrompe a atual
 * (`interrupted`), mas, pausado, só entra na fila; `stop` interrompe a atual e despausa.
 */
function fakeTts() {
  const calls: string[] = [];
  const spoken: Parameters<Tts['speak']>[1][] = [];
  let current: Utterance | null = null;
  let paused = false;
  let voices: VoiceInfo[][] = [[VOICE]];
  const interrupt = () => {
    const u = current;
    current = null;
    u?.onEvent({ type: 'interrupted' });
  };
  const tts: Tts = {
    speak(text, options) {
      calls.push(`speak ${text}`);
      spoken.push(options);
      if (paused) return; // na fila, sem som
      interrupt();
      current = { text, onEvent: options.onEvent };
      current.onEvent({ type: 'start' });
    },
    pause() {
      calls.push('pause');
      paused = true;
    },
    resume() {
      calls.push('resume');
      paused = false;
    },
    stop() {
      calls.push('stop');
      interrupt();
      paused = false;
    },
    getVoices: async () => (voices.length > 1 ? voices.shift()! : voices[0]!),
  };
  return {
    tts, calls, spoken,
    get current() {
      return current?.text ?? null;
    },
    /** Respostas de `getVoices`, em ordem; a última se repete. */
    setVoices: (...lists: VoiceInfo[][]) => void (voices = lists),
    /** Uma palavra da fala em curso, se ela não está pausada. */
    word: () => void (!paused && current?.onEvent({ type: 'word', charIndex: 0, length: 3 })),
    /** Outra extensão fala. */
    other: (text: string) => {
      interrupt();
      current = { text, onEvent: () => {} };
    },
  };
}

function setup() {
  const fake = fakeTts();
  const inbox = new Map<number, ContentMessage[]>();
  const gone = new Set<number>();
  const voice = createSystemVoice({
    tts: fake.tts,
    toTab: async (tabId, msg) => {
      if (gone.has(tabId)) throw new Error('Could not establish connection. Receiving end does not exist.');
      inbox.set(tabId, [...(inbox.get(tabId) ?? []), msg]);
    },
  });
  /** Os eventos de fala que chegaram à aba, como `id tipo`. */
  const events = (tabId: number) =>
    (inbox.get(tabId) ?? []).flatMap((m) => (m.type === 'speech-event' ? [`${m.id} ${m.event.type}`] : []));
  return { fake, voice, events, closeTab: (tabId: number) => void gone.add(tabId) };
}

const req = (id: number, text: string, voiceName = 'Luciana'): SpeakMessage => ({ id, text, rate: 1.5, volume: 0.8, voiceName, lang: 'pt-BR' });
const flush = () => vi.advanceTimersByTimeAsync(1);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('voz do sistema: vozes', () => {
  it('espera a lista de vozes chegar (no macOS ela vem vazia no começo)', async () => {
    const t = setup();
    t.fake.setVoices([], [], [VOICE]);
    const voices = t.voice.voices();
    await vi.advanceTimersByTimeAsync(200);
    expect(await voices).toEqual([VOICE]);
  });

  it('desiste depois de 3 s e devolve a lista vazia', async () => {
    const t = setup();
    t.fake.setVoices([]);
    let result: VoiceInfo[] | null = null;
    void t.voice.voices().then((v) => (result = v));
    await vi.advanceTimersByTimeAsync(2900);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(result).toEqual([]);
  });
});

describe('voz do sistema: fala', () => {
  it('fala com a voz, a velocidade e o volume pedidos, sem fila', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Olá.'));
    expect(t.fake.spoken[0]).toMatchObject({ voiceName: 'Luciana', lang: undefined, rate: 1.5, volume: 0.8, enqueue: false });
  });

  it('sem voz escolhida, fala no idioma', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Olá.', ''));
    expect(t.fake.spoken[0]).toMatchObject({ voiceName: undefined, lang: 'pt-BR' });
  });

  it('os eventos voltam para a aba que pediu, com o id da frase', async () => {
    const t = setup();
    t.voice.speak(1, req(7, 'Olá.'));
    t.fake.word();
    await flush();
    expect(t.events(1)).toEqual(['7 start', '7 word']);
    expect(t.events(2)).toEqual([]);
  });

  it('depois de uma pausa, para antes de falar a frase nova (senão o Chromium a deixa na fila)', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Um.'));
    t.voice.pause(1);
    t.voice.speak(1, req(2, 'Dois.'));
    expect(t.fake.calls).toEqual(['speak Um.', 'pause', 'stop', 'speak Dois.']);
    expect(t.fake.current).toBe('Dois.');
  });

  it('retomar depois da pausa não para a fala seguinte', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Um.'));
    t.voice.pause(1);
    t.voice.resume(1);
    t.voice.speak(1, req(2, 'Dois.'));
    expect(t.fake.calls).toEqual(['speak Um.', 'pause', 'resume', 'speak Dois.']);
  });
});

describe('voz do sistema: aba que some', () => {
  it('a fala para quando a aba dona fecha ou navega', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Um.'));
    t.voice.tabGone(1);
    expect(t.fake.calls).toEqual(['speak Um.', 'stop']);
  });

  it('outra aba que fecha não para a fala', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Um.'));
    t.voice.tabGone(2);
    expect(t.fake.calls).toEqual(['speak Um.']);
  });

  it('depois de parar, a aba não é mais dona: fechar não para de novo', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Um.'));
    t.voice.stop(1);
    t.voice.tabGone(1);
    expect(t.fake.calls).toEqual(['speak Um.', 'stop']);
  });

  it('o evento que não chega à aba para a fala dela', async () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Um.'));
    t.closeTab(1);
    t.fake.word();
    await flush();
    expect(t.fake.calls).toEqual(['speak Um.', 'stop']);
  });
});

describe('voz do sistema: dona da fala', () => {
  it('pausa, retomada e parada de outra aba não mexem na fala da dona', () => {
    const t = setup();
    t.voice.speak(1, req(1, 'Um.'));
    t.voice.speak(2, req(1, 'Dois.'));
    t.voice.pause(1);
    t.voice.resume(1);
    t.voice.stop(1);
    expect(t.fake.calls).toEqual(['speak Um.', 'speak Dois.']);
    t.voice.pause(2);
    t.voice.resume(2);
    t.voice.stop(2);
    expect(t.fake.calls).toEqual(['speak Um.', 'speak Dois.', 'pause', 'resume', 'stop']);
  });

  it('a aba que perde a voz recebe interrupted com o id da frase atual', async () => {
    const t = setup();
    t.voice.speak(1, req(4, 'Um.'));
    t.voice.speak(2, req(1, 'Dois.'));
    await flush();
    expect(t.events(1)).toEqual(['4 start', '4 interrupted']);
    expect(t.events(2)).toEqual(['1 start']);
  });
});

/** A Narração de verdade em cada aba, todas falando pela mesma Voz do sistema. */
function tabs() {
  const fake = fakeTts();
  const narrations = new Map<number, Narration>();
  const voice = createSystemVoice({
    tts: fake.tts,
    toTab: async (tabId, msg) => {
      if (msg.type === 'speech-event') narrations.get(tabId)!.speechEvent(msg.id, msg.event);
    },
  });
  const reader = (tabId: number, text: string) => {
    const engine: SpeechEngine = {
      slowStart: false,
      speak: (r) => voice.speak(tabId, r),
      pause: () => voice.pause(tabId),
      resume: () => voice.resume(tabId),
      stop: () => voice.stop(tabId),
    };
    const n = createNarration({
      tts: engine,
      neural: { ...engine, reset() {} },
      onSentence() {},
      onWord() {},
      onChange() {},
      useSystemVoice: () => undefined,
    });
    n.setVoice('Luciana', false);
    narrations.set(tabId, n);
    n.load([text], 'pt-BR');
    return n;
  };
  /** O tempo passa com o tts falando: uma palavra por segundo para a fala em curso. */
  const talk = (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      t.fake.word();
      vi.advanceTimersByTime(1000);
    }
  };
  const t = { fake, voice, reader, talk, speaks: () => fake.calls.filter((c) => c.startsWith('speak')) };
  return t;
}

const A = 'Frase da aba A.';
const B = 'Frase da aba B.';

describe('voz do sistema: duas abas lendo', () => {
  it('a aba que perde a voz pausa e não a toma de volta sozinha', () => {
    const t = tabs();
    const a = t.reader(1, A);
    t.talk(2000);
    const b = t.reader(2, B);
    t.talk(60_000);
    expect(a.state).toMatchObject({ playing: true, paused: true, stalls: 0 });
    expect(b.state).toMatchObject({ playing: true, paused: false, stalls: 0 });
    expect(t.speaks()).toEqual([`speak ${A}`, `speak ${B}`]);
    expect(t.fake.current).toBe(B);
  });

  it('o play na aba que perdeu a voz recomeça a frase dela, e a outra pausa', () => {
    const t = tabs();
    const a = t.reader(1, A);
    const b = t.reader(2, B);
    a.toggle();
    expect(t.fake.current).toBe(A);
    expect(a.state.paused).toBe(false);
    expect(b.state.paused).toBe(true);
    t.talk(60_000);
    expect(t.speaks()).toEqual([`speak ${A}`, `speak ${B}`, `speak ${A}`]);
  });

  it('fechar o leitor na aba que perdeu a voz não para a fala da outra', () => {
    const t = tabs();
    const a = t.reader(1, A);
    t.reader(2, B);
    a.stop();
    expect(t.fake.current).toBe(B);
  });

  it('outra extensão que usa o tts: a leitura pausa, e o play recomeça a frase', () => {
    const t = tabs();
    const a = t.reader(1, A);
    t.talk(2000);
    t.fake.other('Outra extensão');
    t.talk(60_000);
    expect(a.state).toMatchObject({ paused: true, stalls: 0 });
    expect(t.fake.current).toBe('Outra extensão');
    a.toggle();
    expect(t.fake.current).toBe(A);
  });
});
