// Cache de modelos: os arquivos do Hugging Face no Cache Storage da extensão. Baixa uma vez por arquivo (quem pede
// durante o download espera o mesmo e recebe a contagem de bytes também), tenta de novo depois de uma falha e apaga o
// que o modelo não usa mais. O Cache Storage e o fetch entram injetados (nos testes, em memória).

import { MODELS, type ModelId } from '../../lib/neural/catalog';

/** O pedaço do `Cache` que o módulo usa. */
export interface FileCache {
  match(url: string): Promise<Response | undefined>;
  put(url: string, res: Response): Promise<void>;
  keys(): Promise<readonly { url: string }[]>;
  delete(url: string): Promise<boolean>;
}

export interface ModelCacheDeps {
  open(name: string): Promise<FileCache>;
  fetch(url: string): Promise<Response>;
  /** Endereço do arquivo do modelo (o e2e troca a base). */
  url(model: ModelId, path: string): string;
}

export interface ModelCache {
  /** Garante o arquivo no cache; `onBytes` conta os bytes que chegam (os já recebidos de um download em andamento também). */
  store(model: ModelId, path: string, onBytes?: (n: number) => void): Promise<void>;
  /** Arquivo do cache (baixado antes, se faltar). */
  asset(model: ModelId, path: string): Promise<Uint8Array>;
  /** O mesmo, como Blob: os arquivos grandes do gepard são lidos em pedaços sem ficar inteiros na memória. */
  blob(model: ModelId, path: string): Promise<Blob>;
  /** Apaga do cache o que o modelo não usa mais (o Kitten int8, trocado pelo int4 na fase 8). */
  prune(model: ModelId): Promise<void>;
}

export function createModelCache(deps: ModelCacheDeps): ModelCache {
  /** Downloads em andamento: quem pede o mesmo arquivo espera a mesma promessa e entra na contagem de bytes. */
  const storing = new Map<string, { done: Promise<void>; received: number; listeners: Set<(n: number) => void> }>();

  function store(model: ModelId, path: string, onBytes?: (n: number) => void): Promise<void> {
    const key = `${model}:${path}`;
    let entry = storing.get(key);
    if (entry) {
      if (onBytes) {
        if (entry.received) onBytes(entry.received);
        entry.listeners.add(onBytes);
      }
      return entry.done;
    }
    const listeners = new Set<(n: number) => void>(onBytes ? [onBytes] : []);
    const fresh = { received: 0, listeners, done: Promise.resolve() };
    fresh.done = (async () => {
      const href = deps.url(model, path);
      const cache = await deps.open(MODELS[model].cache);
      if (await cache.match(href)) return;
      const net = await deps.fetch(href);
      if (!net.ok || !net.body) throw new Error(`${path}: HTTP ${net.status}`);
      // O corpo vai direto para o cache, sem ficar inteiro na memória; os bytes são contados no caminho.
      const counted = net.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          fresh.received += chunk.byteLength;
          for (const l of listeners) l(chunk.byteLength);
          out.enqueue(chunk);
        },
      }));
      await cache.put(href, new Response(counted));
    })().finally(() => storing.delete(key));
    storing.set(key, fresh);
    return fresh.done;
  }

  return {
    store,
    async asset(model, path) {
      await store(model, path);
      const res = await (await deps.open(MODELS[model].cache)).match(deps.url(model, path));
      if (!res) throw new Error(`${path}: fora do cache`);
      return new Uint8Array(await res.arrayBuffer());
    },
    async blob(model, path) {
      await store(model, path);
      const res = await (await deps.open(MODELS[model].cache)).match(deps.url(model, path));
      if (!res) throw new Error(`${path}: fora do cache`);
      return res.blob();
    },
    async prune(model) {
      const cache = await deps.open(MODELS[model].cache);
      const keep = new Set(MODELS[model].files.map((f) => deps.url(model, f.path)));
      for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req.url);
    },
  };
}
