import { describe, expect, it } from 'vitest';
import type { WorkerRequest, WorkerResponse } from '../../entrypoints/engine/worker';
import { createWorkerPool, type WorkerLike } from '../../entrypoints/engine/worker-pool';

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
