import { describe, expect, it } from 'vitest';
import type { WorkerRequest, WorkerResponse } from '../../entrypoints/engine/worker-serve';
import type { Session } from '../../entrypoints/engine/models/model';
import { createWorkerPool, reopening, withFallback, type WorkerLike } from '../../entrypoints/engine/worker-pool';

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  sent: WorkerRequest[] = [];
  terminated = false;
  postMessage(msg: WorkerRequest) {
    this.sent.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: WorkerResponse) {
    this.onmessage?.({ data } as MessageEvent<WorkerResponse>);
  }
  /** O worker cai (falta de memória, por exemplo): o navegador avisa pelo `onerror`. */
  crash(message = 'out of memory') {
    this.onerror?.({ message } as ErrorEvent);
  }
  /** Ids dos trechos que este worker recebeu. */
  get runs() {
    return this.sent.flatMap((m) => (m.type === 'run' ? [m.id] : []));
  }
  done(id: number, value: number) {
    this.reply({ type: 'done', id, audio: new Float32Array([value]), durations: new Float32Array([1]) });
  }
}

const MODEL = new Uint8Array([1, 2, 3]);
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Situação de uma promessa depois de os eventos pendentes rodarem. */
async function status(p: Promise<unknown>) {
  let s = 'pendente';
  p.then(() => (s = 'resolvida'), () => (s = 'rejeitada'));
  await flush();
  return s;
}

function spawner() {
  const workers: FakeWorker[] = [];
  const spawn = () => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  };
  return { workers, spawn };
}

/** Um pool aberto, com todos os workers prontos. */
async function open(size: number) {
  const { workers, spawn } = spawner();
  const opening = createWorkerPool({ spawn, size, threads: 1, model: MODEL });
  for (const w of workers) w.reply({ type: 'ready' });
  const pool = await opening;
  const run = () => pool.run(new BigInt64Array([1n]), new Float32Array([0]), 1);
  return { workers, spawn, pool, run };
}

describe('pool de workers: abertura', () => {
  it('se um worker não abre, encerra todos, também o que já abriu', async () => {
    const { workers, spawn } = spawner();
    const opening = createWorkerPool({ spawn, size: 2, threads: 1, model: MODEL });
    workers[0]!.reply({ type: 'ready' });
    workers[1]!.reply({ type: 'error', error: 'sem memória' });
    await expect(opening).rejects.toThrow('sem memória');
    expect(workers.map((w) => w.terminated)).toEqual([true, true]);
  });

  it('abre os workers com o modelo e as threads, e fica pronto só quando todos respondem', async () => {
    const { workers, spawn } = spawner();
    const opening = createWorkerPool({ spawn, size: 2, threads: 3, model: MODEL });
    expect(workers.map((w) => w.sent)).toEqual([
      [{ type: 'init', model: MODEL, threads: 3 }],
      [{ type: 'init', model: MODEL, threads: 3 }],
    ]);
    workers[0]!.reply({ type: 'ready' });
    expect(await status(opening)).toBe('pendente');
    workers[1]!.reply({ type: 'ready' });
    expect(await status(opening)).toBe('resolvida');
  });

  it('rejeita se um worker não abre a sessão', async () => {
    const { workers, spawn } = spawner();
    const opening = createWorkerPool({ spawn, size: 1, threads: 1, model: MODEL });
    workers[0]!.reply({ type: 'error', error: 'modelo inválido' });
    await expect(opening).rejects.toThrow('modelo inválido');
  });

  it('rejeita se um worker cai durante a abertura', async () => {
    const { workers, spawn } = spawner();
    const opening = createWorkerPool({ spawn, size: 1, threads: 1, model: MODEL });
    workers[0]!.crash('sem memória');
    await expect(opening).rejects.toThrow('worker: sem memória');
  });
});

describe('pool de workers: trechos', () => {
  it('cada trecho vai para o primeiro worker livre; com todos ocupados, espera o próximo que se livrar', async () => {
    const t = await open(2);
    const a = t.run();
    const b = t.run();
    const c = t.run();
    expect(t.workers.map((w) => w.runs)).toEqual([[0], [1]]);
    t.workers[1]!.done(1, 0.5);
    expect(t.workers.map((w) => w.runs)).toEqual([[0], [1, 2]]);
    t.workers[0]!.done(0, 0.25);
    t.workers[1]!.done(2, 0.75);
    expect((await a).audio).toEqual(new Float32Array([0.25]));
    expect((await b).audio).toEqual(new Float32Array([0.5]));
    expect((await c).audio).toEqual(new Float32Array([0.75]));
  });

  it('o erro de um trecho rejeita só ele, e o worker volta a servir', async () => {
    const t = await open(1);
    const a = t.run();
    const b = t.run();
    t.workers[0]!.reply({ type: 'error', id: 0, error: 'entrada longa demais' });
    await expect(a).rejects.toThrow('entrada longa demais');
    expect(t.workers[0]!.runs).toEqual([0, 1]);
    t.workers[0]!.done(1, 1);
    expect(await status(b)).toBe('resolvida');
  });
});

describe('pool de workers: worker que cai depois de aberto', () => {
  it('rejeita na hora o trecho que estava nele', async () => {
    const t = await open(2);
    const a = t.run();
    t.workers[0]!.crash('sem memória');
    expect(await status(a)).toBe('rejeitada');
    await expect(a).rejects.toThrow('worker: sem memória');
  });

  it('o pool é descartado: os outros trechos rejeitam, os workers são encerrados e um trecho novo falha na hora', async () => {
    const t = await open(2);
    const a = t.run();
    const b = t.run();
    const c = t.run(); // na fila
    t.workers[0]!.crash();
    expect(await Promise.all([status(a), status(b), status(c)])).toEqual(['rejeitada', 'rejeitada', 'rejeitada']);
    expect(t.workers.map((w) => w.terminated)).toEqual([true, true]);
    expect(await status(t.run())).toBe('rejeitada');
  });
});

describe('pool de workers: reabertura', () => {
  /** Abre pools de 1 worker; `fail` faz a próxima abertura falhar. */
  function sessions() {
    const { workers, spawn } = spawner();
    const state = { fail: false };
    const session = reopening((onBroken) => {
      const opening = createWorkerPool({ spawn, size: 1, threads: 1, model: MODEL, onBroken });
      workers.at(-1)!.reply(state.fail ? { type: 'error', error: 'não abriu' } : { type: 'ready' });
      return opening;
    });
    return { workers, session, state };
  }

  it('o pool aberto serve as próximas frases', async () => {
    const t = sessions();
    expect(await t.session()).toBe(await t.session());
    expect(t.workers).toHaveLength(1);
  });

  it('depois que um worker cai, a próxima frase abre um pool novo', async () => {
    const t = sessions();
    const first = await t.session();
    t.workers[0]!.crash();
    const second = await t.session();
    expect(second).not.toBe(first);
    expect(t.workers).toHaveLength(2);
  });

  it('a abertura que falha não fica guardada: a próxima chamada tenta de novo', async () => {
    const t = sessions();
    t.state.fail = true;
    await expect(t.session()).rejects.toThrow('não abriu');
    t.state.fail = false;
    await t.session();
    expect(t.workers).toHaveLength(2);
  });
});

describe('withFallback', () => {
  /** Uma sessão que devolve `value` no áudio, ou falha. */
  function fake(value: number, failing = false) {
    const calls: bigint[][] = [];
    return {
      calls,
      async run(ids: BigInt64Array, _style: Float32Array, _speed: number) {
        calls.push([...ids]);
        // Como o pool de verdade, que transfere o buffer ao worker.
        structuredClone(ids.buffer, { transfer: [ids.buffer as ArrayBuffer] });
        if (failing) throw new Error('GPU perdida');
        return { audio: new Float32Array([value]), durations: new Float32Array([1]) };
      },
    };
  }
  const run = async (s: Session) => (await s.run(new BigInt64Array([7n]), new Float32Array([0]), 1)).audio[0];

  it('usa a GPU enquanto ela responde, sem abrir o WASM', async () => {
    let opened = 0;
    const s = await withFallback(async () => fake(1), async () => (opened++, fake(2)), () => {});
    expect(await run(s)).toBe(1);
    expect(opened).toBe(0);
  });

  it('se a GPU não abre, entrega o WASM e avisa', async () => {
    const why: string[] = [];
    const s = await withFallback(() => Promise.reject(new Error('sem GPU')), async () => fake(2), (e) => why.push((e as Error).message));
    expect(await run(s)).toBe(2);
    expect(why).toEqual(['sem GPU']);
  });

  it('um trecho que falha na GPU é refeito no WASM, e os seguintes também, com um aviso só', async () => {
    const gpu = fake(1, true);
    const cpu = fake(2);
    let opened = 0;
    let warned = 0;
    const s = await withFallback(async () => gpu, async () => (opened++, cpu), () => warned++);
    expect(await Promise.all([run(s), run(s)])).toEqual([2, 2]);
    expect(await run(s)).toBe(2);
    expect(cpu.calls).toEqual([[7n], [7n], [7n]]);
    expect(gpu.calls).toHaveLength(2);
    expect([opened, warned]).toEqual([1, 1]);
  });

  it('se o WASM não abre depois da falha, o trecho seguinte tenta abrir de novo', async () => {
    let opened = 0;
    const s = await withFallback(async () => fake(1, true), async () => {
      if (!opened++) throw new Error('sem memória');
      return fake(2);
    }, () => {});
    await expect(run(s)).rejects.toThrow('sem memória');
    expect(await run(s)).toBe(2);
  });
});

describe('corte nas vírgulas', () => {
  it('só um pool com vários workers pede a frase cortada', async () => {
    expect([(await open(1)).pool.split, (await open(3)).pool.split]).toEqual([false, true]);
  });

  it('na GPU a frase vai inteira; na reserva sem threads, cortada, inclusive depois de uma falha', async () => {
    let broken = false;
    const gpu: Session = { split: false, run: async () => (broken ? Promise.reject(new Error('GPU perdida')) : { audio: new Float32Array(1), durations: new Float32Array(1) }) };
    const cpu: Session = { split: true, run: async () => ({ audio: new Float32Array(1), durations: new Float32Array(1) }) };
    const s = await withFallback(async () => gpu, async () => cpu, () => {});
    expect(s.split).toBe(false);
    broken = true;
    await s.run(new BigInt64Array([1n]), new Float32Array([0]), 1);
    expect(s.split).toBe(true);
  });
});
