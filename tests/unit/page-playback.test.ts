// A reprodução na página (Safari): o Motor é uma ligação falsa, e o AudioContext só toca depois de um clique (unlock).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AUTOPLAY_BLOCKED, type EngineMessage, type EngineRequest } from '../../lib/messages';
import { playInPage } from '../../lib/page-playback';

let gesture = false;
let started: { length: number; onended?: () => void }[] = [];

class FakeContext {
  currentTime = 0;
  state = 'suspended';
  destination = {};
  createGain = () => ({ gain: { value: 1 }, connect() {} });
  createBuffer = (_c: number, length: number) => ({ length, getChannelData: () => new Float32Array(length) });
  createBufferSource() {
    const s = {
      buffer: null as { length: number } | null, onended: undefined as (() => void) | undefined, length: 0,
      connect() {}, disconnect() {}, stop() {}, start: () => void ((s.length = s.buffer!.length), started.push(s)),
    };
    return s;
  }
  resume() {
    if (!gesture) return new Promise<void>(() => {});
    this.state = 'running';
    return Promise.resolve();
  }
  async suspend() {
    this.state = 'suspended';
  }
}

beforeEach(() => {
  gesture = false;
  started = [];
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const speak = (id: number): EngineRequest =>
  ({ to: 'fala-engine', type: 'speak', id, text: 'Olá.', lang: 'pt-BR', voice: 'kt_beatriz', speed: 1, volume: 1, next: [] });
const chunk = (n: number) => ({ audio: new Float32Array(n), sampleRate: 24_000, events: [] });

async function setup() {
  const asked: EngineRequest[] = [];
  const out: EngineMessage[] = [];
  let reply!: (m: EngineMessage) => void;
  const close = vi.fn();
  const link = playInPage({ open: async (r) => ((reply = r), (m) => void asked.push(m)), close });
  const send = await link.open((m) => void out.push(m));
  return { link, send, asked, out, close, reply: (m: EngineMessage) => reply(m) };
}
const events = (out: EngineMessage[]) => out.map((m) => (m.type === 'event' ? m.event.errorMessage ?? m.event.type : m.type));

it('pede só a síntese ao Motor e toca os trechos na ordem', async () => {
  const t = await setup();
  gesture = true;
  t.link.unlock();
  void t.send(speak(1));
  expect(t.asked).toMatchObject([{ type: 'synth', synth: 1, text: 'Olá.' }]);
  t.reply({ from: 'fala-engine', type: 'chunk', synth: 1, chunk: chunk(10), last: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(started.map((s) => s.length)).toEqual([10]);
  t.reply({ from: 'fala-engine', type: 'chunk', synth: 1, chunk: chunk(20), last: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(started.map((s) => s.length)).toEqual([10, 20]);
  started[1]!.onended!();
  expect(events(t.out)).toEqual(['start', 'end']);
});

it('sem clique, avisa do bloqueio; o clique no play libera, sem sintetizar de novo', async () => {
  const t = await setup();
  void t.send(speak(1));
  t.reply({ from: 'fala-engine', type: 'chunk', synth: 1, chunk: chunk(10), last: true });
  await vi.advanceTimersByTimeAsync(1000);
  expect(events(t.out)).toEqual([AUTOPLAY_BLOCKED]);
  gesture = true;
  t.link.unlock();
  gesture = false; // o clique já passou quando a frase chega
  void t.send(speak(2));
  await vi.advanceTimersByTimeAsync(0);
  expect(started).toHaveLength(1);
  expect(t.asked).toHaveLength(1);
});

it('falha da síntese vira erro da frase, e fechar encerra as pendentes', async () => {
  const t = await setup();
  void t.send(speak(1));
  t.reply({ from: 'fala-engine', type: 'synth-failed', synth: 1, error: 'sem memória' });
  await vi.advanceTimersByTimeAsync(0);
  expect(events(t.out)).toEqual(['sem memória']);
  void t.send(speak(2));
  t.link.close();
  await vi.advanceTimersByTimeAsync(0);
  expect(t.close).toHaveBeenCalled();
  expect(events(t.out)).toEqual(['sem memória']); // quem fechou não quer mais notícias
});

it('o download e as notícias dele passam direto', async () => {
  const t = await setup();
  void t.send({ to: 'fala-engine', type: 'download', model: 'kitten', lang: 'pt-BR' });
  t.reply({ from: 'fala-engine', type: 'progress', pct: 0.5 });
  expect(t.asked).toMatchObject([{ type: 'download' }]);
  expect(events(t.out)).toEqual(['progress']);
});
