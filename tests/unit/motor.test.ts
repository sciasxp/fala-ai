import { describe, expect, it, vi } from 'vitest';
import { createMotor } from '../../entrypoints/engine/core';
import type { NaturalModel } from '../../entrypoints/engine/models/model';
import type { EngineMessage } from '../../lib/messages';
import { MODELS, type ModelId } from '../../lib/neural/catalog';

/** Modelo falso: guarda as chamadas e devolve um trecho vazio. */
function fakeModel(name: ModelId, calls: string[], opts: { prepareFails?: string } = {}): NaturalModel {
  return {
    async synth(text, _lang, voice) {
      calls.push(`${name} synth ${voice} ${text}`);
      return [];
    },
    async parts(text, _lang, voice) {
      calls.push(`${name} parts ${voice} ${text}`);
      return [];
    },
    async prepare(lang) {
      calls.push(`${name} prepare ${lang}`);
      if (opts.prepareFails) throw new Error(opts.prepareFails);
    },
  };
}

/** Cache falso: cada arquivo chega em `parts` pedaços iguais; os do conjunto `cached` já estão lá (sem bytes). */
function fakeCache(opts: { parts?: number; cached?: Set<string>; fail?: string } = {}) {
  const stored: string[] = [];
  return {
    stored,
    cache: {
      async store(model: ModelId, path: string, onBytes?: (n: number) => void) {
        if (opts.fail === path) throw new Error(`falhou ${path}`);
        stored.push(`${model}/${path}`);
        if (opts.cached?.has(path)) return;
        const bytes = MODELS[model].files.find((f) => f.path === path)!.bytes;
        const parts = opts.parts ?? 1000;
        let sent = 0;
        for (let k = 1; k <= parts; k++) {
          const n = Math.round((bytes * k) / parts) - sent;
          sent += n;
          onBytes?.(n);
        }
      },
    },
  };
}

function setup(opts: Parameters<typeof fakeCache>[0] & { prepareFails?: string } = {}) {
  const calls: string[] = [];
  const { cache, stored } = fakeCache(opts);
  const motor = createMotor({
    models: { kokoro: fakeModel('kokoro', calls, opts), kitten: fakeModel('kitten', calls, opts), gepard: fakeModel('gepard', calls, opts) },
    cache,
  });
  return { motor, calls, stored };
}

describe('motor: síntese', () => {
  it('fala com o modelo da voz', async () => {
    const t = setup();
    await t.motor.synth('Olá.', 'pt-BR', 'kt_beatriz');
    await t.motor.synth('Olá.', 'pt-BR', 'pf_dora');
    expect(t.calls).toEqual(['kitten synth kt_beatriz Olá.', 'kokoro synth pf_dora Olá.']);
  });

  it('pede a voz natural sempre a 1×, qualquer que seja a velocidade da leitura', async () => {
    const speeds: number[] = [];
    const made = { audio: new Float32Array(24000), sampleRate: 24000, events: [] };
    const model: NaturalModel = {
      synth: async () => [made],
      parts: async (_t, _l, _v, speed) => (speeds.push(speed), [Promise.resolve(made)]),
      prepare: async () => {},
    };
    const motor = createMotor({ models: { kokoro: model, kitten: model, gepard: model }, cache: fakeCache().cache });
    const out: EngineMessage[] = [];
    const host = motor.createEngineHost((m) => void out.push(m));
    for (const voice of ['kt_beatriz', 'pf_dora', 'gp_dev']) {
      host({ to: 'fala-engine', type: 'synth', synth: 1, text: 'Olá.', lang: 'pt-BR', voice, speed: 2 });
    }
    await vi.waitFor(() => expect(out).toHaveLength(3));
    expect(speeds).toEqual([1, 1, 1]);
  });

  it('entrega os trechos que o gepard acrescenta enquanto gera', async () => {
    const made = { audio: new Float32Array(10), sampleRate: 24000, events: [] };
    const list = [Promise.resolve(made)];
    list[0] = Promise.resolve().then(() => (list.push(Promise.resolve(made)), made));
    const model: NaturalModel = { synth: async () => [], parts: async () => list, prepare: async () => {} };
    const motor = createMotor({ models: { kokoro: model, kitten: model, gepard: model }, cache: fakeCache().cache });
    const out: EngineMessage[] = [];
    motor.createEngineHost((m) => void out.push(m))({ to: 'fala-engine', type: 'synth', synth: 1, text: 'Olá.', lang: 'pt-BR', voice: 'gp_dev', speed: 1 });
    await vi.waitFor(() => expect(out.map((m) => m.type === 'chunk' && m.last)).toEqual([false, true]));
  });

  it('encurta o silêncio das pontas da frase na reprodução do Kitten e do Kokoro, não na do gepard', async () => {
    const audio = new Float32Array(24000);
    audio.fill(0.5, 9600, 14400);
    const made = { audio, sampleRate: 24000, events: [] };
    const model: NaturalModel = { synth: async () => [made], parts: async () => [Promise.resolve(made)], prepare: async () => {} };
    const motor = createMotor({ models: { kokoro: model, kitten: model, gepard: model }, cache: fakeCache().cache });
    const spoken = async (voice: string) => {
      const sources: Float32Array[] = [];
      vi.stubGlobal('AudioContext', class {
        state = 'running';
        currentTime = 0;
        destination = {};
        createGain = () => ({ gain: { value: 1 }, connect() {} });
        createBuffer = (_c: number, length: number) => {
          const data = new Float32Array(length);
          sources.push(data);
          return { getChannelData: () => data };
        };
        createBufferSource = () => ({ connect() {}, disconnect() {}, start() {}, stop() {} });
        resume = async () => {};
      });
      const host = motor.createEngineHost(() => {});
      host({ to: 'fala-engine', type: 'speak', id: 1, text: 'Olá.', lang: 'pt-BR', voice, speed: 1, volume: 1, next: [] });
      await vi.waitFor(() => expect(sources).toHaveLength(1));
      host({ to: 'fala-engine', type: 'stop' });
      return sources[0]!.length;
    };
    expect(await spoken('kt_beatriz')).toBe(4800 + 2 * 1200);
    expect(await spoken('pf_dora')).toBe(4800 + 2 * 3000);
    expect(await spoken('gp_dev')).toBe(24000);
    vi.unstubAllGlobals();
  });

  it('recusa um nome de voz fora do formato, ainda com o prefixo, por exemplo', async () => {
    const t = setup();
    await expect(t.motor.synth('Olá.', 'pt-BR', 'neural:pf_dora')).rejects.toThrow('voz inválida: neural:pf_dora');
    expect(t.calls).toEqual([]);
  });
});

describe('motor: download', () => {
  it('avisa o progresso de 1% em 1%, de 0 a 1, e depois abre a sessão do idioma', async () => {
    const t = setup();
    const progress: number[] = [];
    await t.motor.download('kitten', 'pt-BR', (p) => progress.push(p));
    expect(progress).toEqual(Array.from({ length: 101 }, (_, k) => k / 100));
    expect(t.stored).toEqual(MODELS.kitten.files.map((f) => `kitten/${f.path}`));
    expect(t.calls).toEqual(['kitten prepare pt-BR']);
  });

  it('o arquivo que já está no cache conta como baixado', async () => {
    const t = setup({ cached: new Set(MODELS.kokoro.files.map((f) => f.path)) });
    const progress: number[] = [];
    await t.motor.download('kokoro', 'en', (p) => progress.push(p));
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.length).toBeLessThanOrEqual(MODELS.kokoro.files.length + 1);
    expect(t.calls).toEqual(['kokoro prepare en']);
  });
});

describe('motor: host de um leitor', () => {
  const download = { to: 'fala-engine', type: 'download', model: 'kitten', lang: 'pt-BR' } as const;
  const until = async (out: EngineMessage[], type: EngineMessage['type']) => {
    for (let k = 0; k < 50 && !out.some((m) => m.type === type); k++) await new Promise((r) => setTimeout(r, 0));
  };

  it('download: manda o progresso e, no fim, downloaded', async () => {
    const t = setup({ parts: 1 });
    const out: EngineMessage[] = [];
    t.motor.createEngineHost((m) => void out.push(m))(download);
    await until(out, 'downloaded');
    expect(out[0]).toEqual({ from: 'fala-engine', type: 'progress', pct: 0 });
    expect(out.at(-2)).toEqual({ from: 'fala-engine', type: 'progress', pct: 1 });
    expect(out.at(-1)).toEqual({ from: 'fala-engine', type: 'downloaded' });
  });

  it('download que falha manda download-failed com o motivo', async () => {
    const t = setup({ fail: MODELS.kitten.files[0]!.path });
    const out: EngineMessage[] = [];
    t.motor.createEngineHost((m) => void out.push(m))(download);
    await until(out, 'download-failed');
    expect(out.at(-1)).toEqual({ from: 'fala-engine', type: 'download-failed', error: `falhou ${MODELS.kitten.files[0]!.path}` });
  });

  it('sessão que não abre depois do download também é falha', async () => {
    const t = setup({ parts: 1, prepareFails: 'sem workers' });
    const out: EngineMessage[] = [];
    t.motor.createEngineHost((m) => void out.push(m))(download);
    await until(out, 'download-failed');
    expect(out.at(-1)).toEqual({ from: 'fala-engine', type: 'download-failed', error: 'sem workers' });
  });
});

describe('motor: só síntese (o iframe do Safari)', () => {
  const synth = { to: 'fala-engine', type: 'synth', synth: 7, text: 'Olá.', lang: 'pt-BR', voice: 'kt_beatriz', speed: 1 } as const;
  const chunk = (n: number) => ({ audio: new Float32Array(n), sampleRate: 24_000, events: [] });
  const motorWith = (parts: NaturalModel['parts']) => {
    const model = { ...fakeModel('kitten', []), parts };
    return createMotor({ models: { kokoro: model, kitten: model, gepard: model }, cache: fakeCache().cache });
  };

  it('manda os trechos na ordem e marca o último', async () => {
    const out: EngineMessage[] = [];
    motorWith(async () => [Promise.resolve(chunk(10)), Promise.resolve(chunk(20))]).createEngineHost((m) => void out.push(m))(synth);
    await vi.waitFor(() => expect(out).toHaveLength(2));
    expect(out).toMatchObject([{ type: 'chunk', synth: 7, last: false }, { type: 'chunk', synth: 7, last: true }]);
  });

  it('frase sem fala: um trecho nulo; falha: synth-failed', async () => {
    const out: EngineMessage[] = [];
    motorWith(async () => []).createEngineHost((m) => void out.push(m))(synth);
    await vi.waitFor(() => expect(out).toEqual([{ from: 'fala-engine', type: 'chunk', synth: 7, chunk: null, last: true }]));
    out.length = 0;
    motorWith(async () => [Promise.reject(new Error('sem memória'))]).createEngineHost((m) => void out.push(m))(synth);
    await vi.waitFor(() => expect(out).toEqual([{ from: 'fala-engine', type: 'synth-failed', synth: 7, error: 'sem memória' }]));
  });
});
