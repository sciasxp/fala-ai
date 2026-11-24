import { describe, expect, it } from 'vitest';
import { createModelCache, type FileCache } from '../../entrypoints/engine/model-cache';
import { MODELS } from '../../lib/neural/catalog';

/** Cache Storage em memória: um Map por nome de cache. */
function memoryCaches() {
  const stores = new Map<string, Map<string, Uint8Array>>();
  const open = async (name: string): Promise<FileCache> => {
    let m = stores.get(name);
    if (!m) stores.set(name, (m = new Map()));
    const files = m;
    return {
      match: async (url) => (files.has(url) ? new Response(files.get(url)!.slice()) : undefined),
      put: async (url, res) => void files.set(url, new Uint8Array(await res.arrayBuffer())),
      keys: async () => [...files.keys()].map((url) => ({ url })),
      delete: async (url) => files.delete(url),
    };
  };
  return { open, stores };
}

/** Fetch controlado pelo teste: cada pedido fica esperando até o teste mandar os pedaços e fechar. */
function manualFetch() {
  const requests: { url: string; push(bytes: number): void; close(): void; fail(status: number): void }[] = [];
  const fetch = (url: string) => new Promise<Response>((resolve) => {
    let ctrl!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctrl = c) });
    let answered = false;
    const answer = () => {
      if (!answered) resolve(new Response(body));
      answered = true;
    };
    requests.push({
      url,
      push: (n) => {
        answer();
        ctrl.enqueue(new Uint8Array(n).fill(7));
      },
      close: () => {
        answer();
        ctrl.close();
      },
      fail: (status) => resolve(new Response(null, { status })),
    });
  });
  return { fetch, requests };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const c = memoryCaches();
  const f = manualFetch();
  const cache = createModelCache({ open: c.open, fetch: f.fetch, url: (model, path) => `https://hf/${model}/${path}` });
  return { cache, ...c, ...f };
}

describe('cache de modelos', () => {
  it('baixa, guarda e conta os bytes; o segundo pedido vem do cache, sem rede', async () => {
    const t = setup();
    let bytes = 0;
    const done = t.cache.store('kitten', 'a.onnx', (n) => void (bytes += n));
    await flush();
    t.requests[0]!.push(3);
    t.requests[0]!.push(5);
    t.requests[0]!.close();
    await done;
    expect(bytes).toBe(8);
    expect(await t.cache.asset('kitten', 'a.onnx')).toEqual(new Uint8Array(8).fill(7));
    expect(t.requests).toHaveLength(1);
  });

  it('dois pedidos do mesmo arquivo: um download só, e os dois contam todos os bytes', async () => {
    const t = setup();
    const counts = [0, 0];
    const first = t.cache.store('kitten', 'a.onnx', (n) => void (counts[0]! += n));
    await flush();
    t.requests[0]!.push(4);
    await flush();
    // A segunda aba pede no meio do download: recebe os 4 já baixados e o que vier depois.
    const second = t.cache.store('kitten', 'a.onnx', (n) => void (counts[1]! += n));
    t.requests[0]!.push(6);
    t.requests[0]!.close();
    await Promise.all([first, second]);
    expect(t.requests).toHaveLength(1);
    expect(counts).toEqual([10, 10]);
  });

  it('falha da rede rejeita, e o pedido seguinte tenta de novo', async () => {
    const t = setup();
    const done = t.cache.store('kokoro', 'm.onnx');
    await flush();
    t.requests[0]!.fail(503);
    await expect(done).rejects.toThrow('m.onnx: HTTP 503');
    const again = t.cache.store('kokoro', 'm.onnx');
    await flush();
    expect(t.requests).toHaveLength(2);
    t.requests[1]!.close();
    await again;
  });

  it('cada modelo tem o próprio cache', async () => {
    const t = setup();
    const done = t.cache.store('kitten', 'a.onnx');
    await flush();
    t.requests[0]!.close();
    await done;
    expect([...t.stores.keys()]).toEqual([MODELS.kitten.cache]);
  });

  it('prune apaga o que o modelo não usa mais e mantém os arquivos dele', async () => {
    const t = setup();
    const files = MODELS.kitten.files.map((f) => f.path);
    const kitten = await t.open(MODELS.kitten.cache);
    for (const path of [...files, 'kitten_int8.onnx']) await kitten.put(`https://hf/kitten/${path}`, new Response(new Uint8Array(1)));
    await t.cache.prune('kitten');
    expect((await kitten.keys()).map((k) => k.url)).toEqual(files.map((p) => `https://hf/kitten/${p}`));
  });
});
