// Pool de workers WASM do motor neural: cada um com uma sessão do modelo, e cada trecho vai para o primeiro livre.
import type { Session } from './models/model';
import type { WorkerRequest, WorkerResponse } from './worker-serve';

/** O que o pool usa de um `Worker` (o real, ou um falso nos testes). */
export interface WorkerLike {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(msg: WorkerRequest, transfer: Transferable[]): void;
  terminate(): void;
}

export interface WorkerPoolOptions {
  spawn(): WorkerLike;
  size: number;
  /** Threads do WASM em cada worker. */
  threads: number;
  /** O arquivo ONNX, copiado para cada worker. */
  model: Uint8Array;
  /** Um worker caiu depois de aberto e o pool foi descartado. */
  onBroken?: () => void;
}

/**
 * Abre `size` workers com o modelo e resolve quando todos estão prontos; rejeita se algum não abrir. Se um worker cai
 * depois, o pool inteiro é descartado: os trechos em andamento e na fila rejeitam na hora, e os seguintes também.
 */
export async function createWorkerPool({ spawn, size, threads, model, onBroken }: WorkerPoolOptions): Promise<Session> {
  const spawned: WorkerLike[] = [];
  const workers = await Promise.all(
    Array.from({ length: size }, () => new Promise<WorkerLike>((resolve, reject) => {
      const w = spawn();
      spawned.push(w);
      w.onmessage = ({ data }) => (data.type === 'ready' ? resolve(w) : reject(new Error(
        data.type === 'error' ? data.error : 'resposta inesperada do worker',
      )));
      w.onerror = (e) => reject(new Error(`worker: ${e.message}`));
      w.postMessage({ type: 'init', model, threads }, []);
    })),
  ).catch((e: unknown) => {
    // Os que abriram (ou ainda abrem) têm uma cópia do modelo: a próxima tentativa abre outros.
    for (const w of spawned) w.terminate();
    throw e;
  });

  const idle = [...workers];
  const waiting: { send(w: WorkerLike): void; reject(e: Error): void }[] = [];
  const pending = new Map<number, { resolve(r: { audio: Float32Array; durations: Float32Array }): void; reject(e: Error): void }>();
  let nextId = 0;
  let broken: Error | null = null;

  function breakPool(why: Error) {
    if (broken) return;
    broken = why;
    for (const w of workers) {
      w.onmessage = null;
      w.onerror = null;
      w.terminate();
    }
    for (const p of [...pending.values(), ...waiting]) p.reject(why);
    pending.clear();
    waiting.length = 0;
    onBroken?.();
  }

  for (const w of workers) {
    // Sem isto, o `onerror` continuaria sendo o `reject` da abertura, que já resolveu, e os trechos deste worker
    // esperariam até o prazo da Narração (60 s).
    w.onerror = (e) => breakPool(new Error(`worker: ${e.message}`));
    w.onmessage = ({ data }) => {
      if (data.type === 'ready' || data.id === undefined) return;
      const p = pending.get(data.id);
      pending.delete(data.id);
      if (data.type === 'done') p?.resolve({ audio: data.audio, durations: data.durations });
      else p?.reject(new Error(data.error));
      const next = waiting.shift();
      if (next) next.send(w);
      else idle.push(w);
    };
  }
  return {
    split: size > 1,
    run(ids, style, speed) {
      return new Promise((resolve, reject) => {
        if (broken) return reject(broken);
        const id = nextId++;
        const send = (w: WorkerLike) => {
          pending.set(id, { resolve, reject });
          w.postMessage({ type: 'run', id, ids, style, speed }, [ids.buffer, style.buffer]);
        };
        const w = idle.shift();
        if (w) send(w);
        else waiting.push({ send, reject });
      });
    },
  };
}

/** Guarda o pool aberto por `open`. Se a abertura falhar ou o pool quebrar, a próxima chamada abre outro. */
export function reopening(open: (onBroken: () => void) => Promise<Session>): () => Promise<Session> {
  let current: Promise<Session> | null = null;
  return () => {
    if (current) return current;
    const mine: Promise<Session> = open(() => {
      if (current === mine) current = null;
    }).catch((e: unknown) => {
      if (current === mine) current = null;
      throw e;
    });
    return (current = mine);
  };
}

/**
 * A sessão de `primary` (a GPU), com a de `fallback` (o WASM) no lugar quando ela não abre ou quando um trecho falha
 * nela: daí em diante, só o `fallback`, e o trecho que falhou é refeito nele. `onFail` é chamado uma vez.
 */
export async function withFallback(
  primary: () => Promise<Session>,
  fallback: () => Promise<Session>,
  onFail: (why: unknown) => void,
): Promise<Session> {
  let first: Session | null = null;
  try {
    first = await primary();
  } catch (e) {
    onFail(e);
  }
  if (!first) return fallback();
  let backup: Session | undefined;
  const second = reopening(async () => (backup = await fallback()));
  const fail = (why: unknown) => {
    if (!first) return; // outro trecho já avisou
    first = null;
    onFail(why);
  };
  return {
    // Depois da falha, vale o corte da reserva.
    get split() {
      return first ? first.split : backup?.split;
    },
    async run(ids, style, speed) {
      if (!first) return (await second()).run(ids, style, speed);
      // O worker leva os buffers junto: a cópia é para refazer o trecho.
      const again = [ids.slice(), style.slice()] as const;
      try {
        return await first.run(ids, style, speed);
      } catch (e) {
        fail(e);
        return (await second()).run(again[0], again[1], speed);
      }
    },
  };
}
