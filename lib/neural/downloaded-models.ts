// Modelos naturais baixados, como o `storage.local` os guarda: `neuralModel: 'ready'` e a lista de ids `neuralModels`.
//
// O background é o único que grava (`createModelKeeper`): o storage não lê e grava numa operação só, e dois downloads
// que terminam juntos, em abas diferentes, não podem apagar o registro um do outro.

import { MODELS, type ModelId } from './catalog';

export const isModelId = (id: unknown): id is ModelId => typeof id === 'string' && Object.hasOwn(MODELS, id);

/** Os modelos guardados. Quem baixou antes dos dois modelos só tem a marca antiga, e ela vale o Kokoro. */
export function storedModels({ neuralModel, neuralModels }: { neuralModel?: unknown; neuralModels?: unknown }): ModelId[] {
  if (Array.isArray(neuralModels) && neuralModels.length) return neuralModels as ModelId[];
  return neuralModel === 'ready' ? ['kokoro'] : [];
}

export interface ModelPorts {
  load(): Promise<Record<string, unknown>>;
  save(items: { neuralModel: 'ready'; neuralModels: ModelId[] }): Promise<void>;
}

export function createModelKeeper(ports: ModelPorts) {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    /** Acrescenta o modelo ao fim da lista, sem repetir: lê, muda e grava, um registro depois do outro. */
    register(model: ModelId): Promise<void> {
      const run = queue.then(async () => {
        const models = storedModels(await ports.load());
        await ports.save({ neuralModel: 'ready', neuralModels: [...new Set([...models, model])] });
      });
      queue = run.catch(() => {});
      return run;
    },
  };
}
