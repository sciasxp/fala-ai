import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNarration, ERROR_MIN_MS, NEURAL_START_MS, type Narration } from '../../lib/narration';
import { AUTOPLAY_BLOCKED } from '../../lib/messages';
import type { SpeakRequest, SpeechEngine } from '../../lib/speech-engine';

function fakeEngine(slowStart: boolean) {
  const spoken: SpeakRequest[] = [];
  const calls: string[] = [];
  const engine: SpeechEngine & { reset(): void } = {
    slowStart,
    speak: (req) => void spoken.push(req),
    pause: () => void calls.push('pause'),
    resume: () => void calls.push('resume'),
    stop: () => void calls.push('stop'),
    reset: () => void calls.push('reset'),
  };
  return { engine, spoken, calls };
}

const SENTENCES = ['Primeira frase.', 'Segunda frase.', 'Terceira frase.', 'Quarta frase.', 'Quinta frase.'];
const NATURAL = 'neural:kt_beatriz';
const SYSTEM = 'Luciana';

function setup(opts: { fallback?: string; reasons?: string[] } = {}) {
  const tts = fakeEngine(false);
  const neural = fakeEngine(true);
  const signals = { sentence: [] as (number | null)[], word: [] as ({ at: number; length: number } | null)[], changes: 0 };
  const narration: Narration = createNarration({
    tts: tts.engine,
    neural: neural.engine,
    onSentence: (i) => void signals.sentence.push(i),
    onWord: (w) => void signals.word.push(w),
    onChange: () => void signals.changes++,
    useSystemVoice: (reason) => {
      opts.reasons?.push(reason);
      return opts.fallback;
    },
  });
  narration.setVoice(SYSTEM, false);
  return { narration, tts, neural, signals };
}

/** A frase em fala tem o `id` do último pedido do motor. */
const lastId = (e: { spoken: SpeakRequest[] }) => e.spoken.at(-1)!.id;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('narração: ler e avançar', () => {
  it('load fala a primeira frase, com as três seguintes para o motor adiantar', () => {
    const { narration, tts, signals } = setup();
    narration.load(SENTENCES, 'pt-BR');
    expect(tts.spoken).toHaveLength(1);
    expect(tts.spoken[0]).toMatchObject({ text: 'Primeira frase.', lang: 'pt-BR', voiceName: SYSTEM, rate: 1, volume: 1 });
    expect(tts.spoken[0]!.next).toEqual(SENTENCES.slice(1, 4));
    expect(signals.sentence).toEqual([0]);
    expect(narration.state).toMatchObject({ playing: true, paused: false, i: 0, total: 5 });
  });

  it('diz ao motor se a frase fecha um parágrafo', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR', 0, [false, true]);
    expect(tts.spoken.at(-1)!.paragraphEnd).toBe(false);
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(tts.spoken.at(-1)!.paragraphEnd).toBe(true);
  });

  it('load começa da frase pedida', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR', 3);
    expect(tts.spoken[0]!.text).toBe('Quarta frase.');
  });

  it('o fim de uma frase fala a próxima e conta a frase ouvida', () => {
    const { narration, tts, signals } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(tts.spoken.at(-1)!.text).toBe('Segunda frase.');
    expect(narration.state).toMatchObject({ i: 1, heard: 1 });
    expect(signals.sentence).toEqual([0, 1]);
  });

  it('depois da última frase, para e limpa o destaque', () => {
    const { narration, tts, signals } = setup();
    narration.load(['Só uma.'], 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(narration.state).toMatchObject({ playing: false, paused: false, i: 1 });
    expect(signals.sentence.at(-1)).toBeNull();
  });

  it('play depois do fim recomeça do começo', () => {
    const { narration, tts } = setup();
    narration.load(['Só uma.'], 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    narration.toggle();
    expect(narration.state).toMatchObject({ playing: true, i: 0, heard: 0 });
    expect(tts.spoken.at(-1)!.text).toBe('Só uma.');
  });

  it('descarta evento de uma frase já interrompida', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const old = lastId(tts);
    narration.skip(1);
    narration.speechEvent(old, { type: 'end' });
    expect(narration.state.i).toBe(1);
    expect(tts.spoken).toHaveLength(2);
  });

  it('palavra: avisa a posição; sem comprimento, mede a palavra no texto', () => {
    const { narration, tts, signals } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'word', charIndex: 0, length: 3 });
    narration.speechEvent(lastId(tts), { type: 'word', charIndex: 9 });
    expect(signals.word.slice(1)).toEqual([{ at: 0, length: 3 }, { at: 9, length: 5 }]); // "frase"
    expect(narration.state.wordEvents).toBe(2);
  });

  it('start mede a latência do primeiro som uma vez só', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    vi.advanceTimersByTime(40);
    narration.speechEvent(lastId(tts), { type: 'start' });
    expect(narration.state.latencyMs).toBe(40);
    vi.advanceTimersByTime(100);
    narration.speechEvent(lastId(tts), { type: 'end' });
    narration.speechEvent(lastId(tts), { type: 'start' });
    expect(narration.state.latencyMs).toBe(40);
  });
});

describe('narração: pular e ajustar', () => {
  it('skip fica dentro da lista e fala a frase nova', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.skip(-1);
    expect(narration.state.i).toBe(0);
    narration.skip(99);
    expect(narration.state.i).toBe(4);
    expect(tts.spoken.at(-1)!.text).toBe('Quinta frase.');
  });

  it('skip sem leitura só move o índice', () => {
    const { narration, tts, signals } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.stop();
    const spoken = tts.spoken.length;
    narration.skip(2);
    expect(narration.state.i).toBe(2);
    expect(tts.spoken).toHaveLength(spoken);
    expect(signals.changes).toBeGreaterThan(0);
  });

  it('velocidade nova recomeça a frase em fala, mas não a pausada', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.setRate(1.5);
    expect(tts.spoken).toHaveLength(2);
    expect(tts.spoken[1]).toMatchObject({ text: 'Primeira frase.', rate: 1.5 });
    narration.pause();
    narration.setRate(2);
    expect(tts.spoken).toHaveLength(2);
    expect(narration.state.rate).toBe(2);
  });

  it('voz nova recomeça só se pedido', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.setVoice('Outra', false);
    expect(tts.spoken).toHaveLength(1);
    narration.setVoice('Outra', true);
    expect(tts.spoken).toHaveLength(2);
    expect(tts.spoken[1]!.voiceName).toBe('Outra');
  });

  it('trocar para a voz natural no meio da leitura para o motor do sistema', () => {
    const { narration, tts, neural } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.setVoice(NATURAL, true);
    expect(tts.calls).toEqual(['stop']);
    expect(neural.spoken).toHaveLength(1);
    expect(neural.spoken[0]!.voiceName).toBe(NATURAL);
  });
});

describe('narração: voz online', () => {
  const ONLINE = 'online:openrouter:microsoft/mai-voice-2.1#pt-BR-Luana:MAI-Voice-2.1';

  it('vai para o Motor, como a natural, com o nome inteiro', () => {
    const { narration, tts, neural } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.setVoice(ONLINE, true);
    expect(tts.calls).toEqual(['stop']);
    expect(neural.spoken.at(-1)!.voiceName).toBe(ONLINE);
  });

  it('falha: o motivo do Motor chega a quem escolhe a voz do sistema', () => {
    const reasons: string[] = [];
    const { narration, tts, neural } = setup({ fallback: SYSTEM, reasons });
    narration.setVoice(ONLINE, false);
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(neural), { type: 'error', errorMessage: 'online-credits: HTTP 402' });
    expect(reasons).toEqual(['online-credits: HTTP 402']);
    expect(tts.spoken.at(-1)).toMatchObject({ text: 'Primeira frase.', voiceName: SYSTEM });
  });
});

describe('narração: pausa', () => {
  it('pausa e retomada vão para o motor que está falando', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.pause();
    expect(narration.state.paused).toBe(true);
    narration.toggle();
    expect(narration.state.paused).toBe(false);
    expect(tts.calls).toEqual(['pause', 'resume']);
    expect(tts.spoken).toHaveLength(1); // retomar não fala de novo
  });

  it('palavra atrasada depois da pausa não religa o vigia (a leitura não volta sozinha)', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const id = lastId(tts);
    narration.pause();
    narration.speechEvent(id, { type: 'word', charIndex: 0, length: 1 });
    vi.advanceTimersByTime(10 * 60_000);
    expect(narration.state).toMatchObject({ paused: true, stalls: 0, uttId: id });
    expect(tts.spoken).toHaveLength(1);
  });

  it('frase que acaba durante a pausa: a próxima espera o play', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const id = lastId(tts);
    narration.pause();
    narration.speechEvent(id, { type: 'end' });
    vi.advanceTimersByTime(60_000);
    expect(narration.state).toMatchObject({ i: 1, paused: true, uttId: id });
    expect(tts.spoken).toHaveLength(1);
    narration.toggle();
    expect(narration.state).toMatchObject({ paused: false, playing: true });
    expect(tts.spoken.at(-1)!.text).toBe('Segunda frase.');
  });

  it('stop descarta os eventos da frase e para o motor', () => {
    const { narration, tts, signals } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const id = lastId(tts);
    narration.stop();
    narration.speechEvent(id, { type: 'end' });
    expect(narration.state).toMatchObject({ playing: false, i: 0 });
    expect(tts.calls).toEqual(['stop']);
    expect(signals.sentence.at(-1)).toBeNull();
    expect(signals.word.at(-1)).toBeNull();
  });
});

describe('narração: voz tomada por outra aba (interrupted)', () => {
  it('vira pausa sem pedir pausa ao motor, e o vigia não retoma a leitura', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const id = lastId(tts);
    narration.speechEvent(id, { type: 'start' });
    narration.speechEvent(id, { type: 'interrupted' });
    vi.advanceTimersByTime(10 * 60_000);
    expect(narration.state).toMatchObject({ playing: true, paused: true, stalls: 0, i: 0 });
    expect(tts.calls).toEqual([]);
    expect(tts.spoken).toHaveLength(1);
  });

  it('o play recomeça a frase em vez de retomar', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const id = lastId(tts);
    narration.speechEvent(id, { type: 'interrupted' });
    narration.toggle();
    expect(narration.state).toMatchObject({ playing: true, paused: false, i: 0 });
    expect(tts.calls).toEqual([]);
    expect(tts.spoken.map((r) => r.text)).toEqual(['Primeira frase.', 'Primeira frase.']);
    expect(lastId(tts)).toBe(id + 1);
  });

  it('tomada durante a pausa: o play também recomeça a frase', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const id = lastId(tts);
    narration.pause();
    narration.speechEvent(id, { type: 'interrupted' });
    narration.toggle();
    expect(tts.calls).toEqual(['pause']);
    expect(tts.spoken.map((r) => r.text)).toEqual(['Primeira frase.', 'Primeira frase.']);
  });

  it('interrupted de uma frase já trocada não pausa', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    const old = lastId(tts);
    narration.skip(1);
    narration.speechEvent(old, { type: 'interrupted' });
    expect(narration.state).toMatchObject({ paused: false, i: 1 });
  });
});

describe('narração: vigia de travamento', () => {
  it('sem nenhum evento, a frase recomeça e conta o travamento', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    vi.advanceTimersByTime(60_000);
    expect(narration.state.stalls).toBeGreaterThanOrEqual(1);
    expect(tts.spoken.length).toBeGreaterThanOrEqual(2);
    expect(tts.spoken[1]!.text).toBe('Primeira frase.');
  });

  it('eventos de palavra mantêm o vigia quieto', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    for (let k = 0; k < 20; k++) {
      vi.advanceTimersByTime(4_000);
      narration.speechEvent(lastId(tts), { type: 'word', charIndex: 0, length: 1 });
    }
    expect(narration.state.stalls).toBe(0);
  });
});

describe('narração: falhas', () => {
  it('erro do motor do sistema: marca o erro, segue para a próxima frase e fica ao menos 6 s à vista', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'error', errorMessage: 'x' });
    expect(narration.state).toMatchObject({ error: 'speech', i: 1 });
    narration.speechEvent(lastId(tts), { type: 'start' });
    expect(narration.state.error).toBe('speech'); // a fala voltou na hora: o aviso não pisca
    narration.speechEvent(lastId(tts), { type: 'end' });
    vi.advanceTimersByTime(ERROR_MIN_MS);
    narration.speechEvent(lastId(tts), { type: 'start' });
    expect(narration.state.error).toBeNull();
  });

  it('erro de fala dispensado sai na hora', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'error', errorMessage: 'x' });
    narration.dismissError();
    expect(narration.state.error).toBeNull();
  });

  it('voz natural que falha: reinicia o motor e a frase recomeça na voz do sistema', () => {
    const { narration, tts, neural } = setup({ fallback: SYSTEM });
    narration.setVoice(NATURAL, false);
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(neural), { type: 'error', errorMessage: 'iframe morreu' });
    expect(neural.calls).toContain('reset');
    expect(narration.state).toMatchObject({ voiceName: SYSTEM, i: 0, error: null });
    expect(tts.spoken.at(-1)).toMatchObject({ text: 'Primeira frase.', voiceName: SYSTEM });
  });

  it('voz natural sem resposta no prazo: cai para a voz do sistema', () => {
    const { narration, tts, neural } = setup({ fallback: SYSTEM });
    narration.setVoice(NATURAL, false);
    narration.load(SENTENCES, 'pt-BR');
    vi.advanceTimersByTime(NEURAL_START_MS - 1);
    expect(tts.spoken).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(neural.calls).toContain('reset');
    expect(tts.spoken.at(-1)).toMatchObject({ text: 'Primeira frase.', voiceName: SYSTEM });
  });

  it('o primeiro som da voz natural arma o vigia normal, não o de 60 s', () => {
    const { narration, neural } = setup({ fallback: SYSTEM });
    narration.setVoice(NATURAL, false);
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(neural), { type: 'start' });
    vi.advanceTimersByTime(NEURAL_START_MS);
    expect(neural.calls).not.toContain('reset');
    expect(narration.state.stalls).toBeGreaterThan(0);
  });

  it('natural falhou sem voz do sistema: marca o erro e segue para a próxima frase', () => {
    const { narration, neural } = setup({ fallback: undefined });
    narration.setVoice(NATURAL, false);
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(neural), { type: 'error' });
    expect(narration.state).toMatchObject({ error: 'speech', i: 1, voiceName: NATURAL });
  });

  it.each([undefined, SYSTEM])('áudio bloqueado (Safari), com reserva %s: pausa na frase e o play fala de novo na mesma voz', (fallback) => {
    const { narration, neural } = setup({ fallback });
    narration.setVoice(NATURAL, false);
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(neural), { type: 'error', errorMessage: AUTOPLAY_BLOCKED });
    expect(narration.state).toMatchObject({ error: 'autoplay', i: 0, playing: true, paused: true });
    expect(neural.spoken).toHaveLength(1);
    narration.toggle();
    expect(neural.spoken).toHaveLength(2);
    expect(neural.spoken.at(-1)!.text).toBe('Primeira frase.');
    expect(narration.state).toMatchObject({ error: null, paused: false, voiceName: NATURAL });
  });

  it('natural falhou durante a pausa: o play fala a frase atual já na voz do sistema', () => {
    const { narration, tts, neural } = setup({ fallback: SYSTEM });
    narration.setVoice(NATURAL, false);
    narration.load(SENTENCES, 'pt-BR');
    const id = lastId(neural);
    narration.pause();
    narration.speechEvent(id, { type: 'error' });
    expect(tts.spoken).toHaveLength(0);
    narration.toggle();
    expect(tts.spoken.at(-1)).toMatchObject({ text: 'Primeira frase.', voiceName: SYSTEM });
  });
});

describe('narração: tempo restante', () => {
  it('sem medição, estima 14 caracteres por segundo a 1×', () => {
    const { narration } = setup();
    narration.load(['a'.repeat(140)], 'pt-BR');
    expect(narration.remainingMs()).toBeCloseTo(10_000);
    narration.setRate(2);
    expect(narration.remainingMs()).toBeCloseTo(5_000);
  });

  it('acabada a leitura, não há tempo restante', () => {
    const { narration, tts } = setup();
    narration.load(['Só uma.'], 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(narration.remainingMs()).toBeNull();
  });

  it('calibra com a fala medida: 100 caracteres em 5 s a 1× valem 20 por segundo', () => {
    const { narration, tts } = setup();
    narration.load(['a'.repeat(100), 'b'.repeat(200)], 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'start' });
    vi.advanceTimersByTime(5_000);
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(narration.state.heardMs).toBe(5_000);
    expect(narration.remainingMs()).toBeCloseTo(10_000); // 200 caracteres a 20/s
  });
});

describe('narração: pausa extra entre frases e parágrafos', () => {
  it('espera a pausa de frase, ou a de parágrafo quando a frase fecha um, antes de falar a próxima', () => {
    const { narration, tts } = setup();
    narration.setPauses({ sentence: 300, paragraph: 1000 });
    narration.load(SENTENCES, 'pt-BR', 0, [false, true]);
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(tts.spoken).toHaveLength(1);
    vi.advanceTimersByTime(299);
    expect(tts.spoken).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(tts.spoken.at(-1)!.text).toBe('Segunda frase.');
    narration.speechEvent(lastId(tts), { type: 'end' });
    vi.advanceTimersByTime(999);
    expect(tts.spoken).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(tts.spoken.at(-1)!.text).toBe('Terceira frase.');
  });

  it('sem pausa extra, a próxima frase sai na hora', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(tts.spoken.at(-1)!.text).toBe('Segunda frase.');
  });

  it('a última frase termina a leitura sem esperar', () => {
    const { narration, tts } = setup();
    narration.setPauses({ sentence: 300, paragraph: 1000 });
    narration.load(['Só uma.'], 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    expect(narration.state.playing).toBe(false);
  });

  it('pausar durante a espera: a próxima frase só sai no play', () => {
    const { narration, tts } = setup();
    narration.setPauses({ sentence: 300, paragraph: 0 });
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    narration.pause();
    vi.advanceTimersByTime(5_000);
    expect(tts.spoken).toHaveLength(1);
    narration.toggle();
    expect(tts.spoken.at(-1)!.text).toBe('Segunda frase.');
  });

  it('pular durante a espera cancela a espera', () => {
    const { narration, tts } = setup();
    narration.setPauses({ sentence: 300, paragraph: 0 });
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    narration.skip(1);
    expect(tts.spoken.at(-1)!.text).toBe('Segunda frase.');
    vi.advanceTimersByTime(300);
    expect(tts.spoken).toHaveLength(2);
  });

  it('velocidade ou volume trocados durante a espera não repetem a frase que acabou', () => {
    const { narration, tts } = setup();
    narration.setPauses({ sentence: 300, paragraph: 0 });
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    narration.setRate(1.5);
    narration.setVolume(0.5, true);
    expect(tts.spoken).toHaveLength(1);
    vi.advanceTimersByTime(300);
    expect(tts.spoken.at(-1)).toMatchObject({ text: 'Segunda frase.', rate: 1.5, volume: 0.5 });
  });

  it('volume com restart recomeça a frase em fala', () => {
    const { narration, tts } = setup();
    narration.load(SENTENCES, 'pt-BR');
    narration.setVolume(0.5, true);
    expect(tts.spoken).toHaveLength(2);
    expect(tts.spoken.at(-1)).toMatchObject({ text: 'Primeira frase.', volume: 0.5 });
  });

  it('stop durante a espera não fala mais nada', () => {
    const { narration, tts } = setup();
    narration.setPauses({ sentence: 300, paragraph: 0 });
    narration.load(SENTENCES, 'pt-BR');
    narration.speechEvent(lastId(tts), { type: 'end' });
    narration.stop();
    vi.advanceTimersByTime(1_000);
    expect(tts.spoken).toHaveLength(1);
  });
});
