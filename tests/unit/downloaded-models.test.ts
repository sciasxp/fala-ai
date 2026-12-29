import { describe, expect, it } from 'vitest';
import { createModelKeeper, isModelId, storedModels } from '../../lib/neural/downloaded-models';

/** Storage assíncrono, como o do navegador: a leitura é uma cópia e a gravação só vale um instante depois. */
function setup(prefs: Record<string, unknown> = {}) {
  const stored: Record<string, unknown> = { ...prefs };
  const fail = { saves: 0 };
  const later = () => new Promise<void>((r) => setTimeout(r));
  const keeper = createModelKeeper({
    load: async () => {
      const copy = { ...stored };
      await later();
      return copy;
    },
    save: async (items) => {
      await later();
      if (fail.saves-- > 0) throw new Error('storage cheio');
      Object.assign(stored, items);
    },
  });
  return { keeper, stored, fail };
}

describe('modelos baixados: o que está guardado', () => {
  it('a lista vale; a marca antiga sozinha é o Kokoro; sem nada, nenhum', () => {
    expect(storedModels({ neuralModel: 'ready', neuralModels: ['kitten'] })).toEqual(['kitten']);
    expect(storedModels({ neuralModel: 'ready' })).toEqual(['kokoro']);
    expect(storedModels({ neuralModel: '', neuralModels: [] })).toEqual([]);
    expect(storedModels({ neuralModels: 'kitten' })).toEqual([]);
    expect(storedModels({})).toEqual([]);
  });

  it('só os ids do catálogo são modelos', () => {
    expect(['kokoro', 'kitten', 'gepard'].every(isModelId)).toBe(true);
    expect(['outro', 'toString', '', 1, undefined].some(isModelId)).toBe(false);
  });
});

describe('modelos baixados: registro', () => {
  it('dois registros pedidos sem esperar um pelo outro ficam os dois', async () => {
    const { keeper, stored } = setup();
    await Promise.all([keeper.register('kitten'), keeper.register('kokoro')]);
    expect(stored).toEqual({ neuralModel: 'ready', neuralModels: ['kitten', 'kokoro'] });
  });

  it('o mesmo modelo registrado duas vezes aparece uma só', async () => {
    const { keeper, stored } = setup();
    await Promise.all([keeper.register('kitten'), keeper.register('kitten')]);
    expect(stored.neuralModels).toEqual(['kitten']);
  });

  it('quem só tinha a marca antiga fica com o Kokoro e o modelo novo no fim', async () => {
    const { keeper, stored } = setup({ neuralModel: 'ready' });
    await keeper.register('kitten');
    expect(stored.neuralModels).toEqual(['kokoro', 'kitten']);
  });

  it('uma gravação que falha é avisada e não impede a seguinte', async () => {
    const { keeper, stored, fail } = setup();
    fail.saves = 1;
    const first = keeper.register('kitten');
    const second = keeper.register('kokoro');
    await expect(first).rejects.toThrow('storage cheio');
    await second;
    expect(stored.neuralModels).toEqual(['kokoro']);
  });
});
